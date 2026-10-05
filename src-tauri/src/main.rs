#![windows_subsystem = "windows"]

mod data;
mod desktop;
mod extra;
mod news;
mod thumb;
mod wallpaper;

use std::path::PathBuf;
use std::sync::Mutex;

use tauri::{Emitter, Manager, State, WebviewWindow};
use windows::core::w;
use windows::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS, HWND};
use windows::Win32::System::Threading::CreateMutexW;

struct AppState {
    cfg: data::Config,
    checks_path: PathBuf,
    checks: Mutex<data::Checks>,
}

#[tauri::command]
fn today(state: State<AppState>) -> data::Today {
    data::today(&state.cfg, &state.checks.lock().unwrap())
}

/// 체크하면 날짜·프로젝트·글을 같이 남긴다. /lightsout 이 읽어서 WORKLOG 에 반영한다
#[tauri::command]
fn set_check(state: State<AppState>, id: String, done: bool, date: String, project: Option<String>, text: String) {
    let mut checks = state.checks.lock().unwrap();
    if done {
        checks.insert(id, data::Checked { date, project, text });
    } else {
        checks.remove(&id);
    }
    data::save_checks(&state.checks_path, &checks);
}

/// 네트워크가 느려도 화면이 멈추지 않게 별도 스레드에서 가져온다
#[tauri::command]
async fn news(state: State<'_, AppState>) -> Result<Vec<news::News>, ()> {
    let queries = state.cfg.news.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || news::fetch(&queries)).await.unwrap_or_default())
}

#[tauri::command]
async fn weather(state: State<'_, AppState>) -> Result<Option<extra::Weather>, ()> {
    let place = state.cfg.weather.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || extra::weather(&place)).await.ok().flatten())
}

/// 핀 보드: 디자인 피드의 page 쪽 기사 전부 (이미지 있는 것)
#[tauri::command]
async fn pins(state: State<'_, AppState>, page: u32) -> Result<Vec<extra::Pick>, ()> {
    let feeds = state.cfg.picks.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || extra::pins(&feeds, page)).await.unwrap_or_default())
}

/// 지금 깔린 바탕화면 사진 (제목을 보여줄 때)
#[tauri::command]
fn wallpaper(app: tauri::AppHandle) -> Option<wallpaper::Photo> {
    wallpaper::current(&app.path().app_cache_dir().ok()?.join("wallpapers"))
}

/// 다음 사진으로 바꾸고 화면에 제목을 알린다. 받는 데 시간이 걸릴 수 있어 별도 스레드에서
fn next_wallpaper(app: &tauri::AppHandle) {
    let Ok(cache) = app.path().app_cache_dir() else { return };
    let app = app.clone();
    std::thread::spawn(move || {
        if let Some(photo) = wallpaper::rotate(&cache.join("wallpapers")) {
            let _ = app.emit("wallpaper", photo);
        }
    });
}

#[tauri::command]
fn open_link(link: String) {
    news::open(&link);
}

/// 창을 주 모니터 위쪽 가운데에 둔다. 크기는 논리 픽셀(CSS px).
/// 숨김 상태에서는 작게 줄여 바탕화면 클릭을 덜 가로챈다.
#[tauri::command]
fn place(window: WebviewWindow, width: f64, height: f64) -> Result<(), String> {
    let mon = window.primary_monitor().map_err(|e| e.to_string())?.ok_or("모니터 없음")?;
    let k = mon.scale_factor();
    let (w, h) = ((width * k).round() as i32, (height * k).round() as i32);
    let x = mon.position().x + (mon.size().width as i32 - w) / 2;
    let hwnd = window.hwnd().map_err(|e| e.to_string())?;
    desktop::place(HWND(hwnd.0 as _), x, mon.position().y, w, h);
    Ok(())
}

fn main() {
    // 하나만 띄운다: 이미 떠 있으면 바로 끝낸다.
    // 두 개가 겹쳐 뜨면 테마가 서로 달라지고, 하나를 숨겼을 때 다른 하나가 잔상처럼 보인다
    let _single = unsafe { CreateMutexW(None, true, w!(r"Local\today-popup")) };
    if unsafe { GetLastError() } == ERROR_ALREADY_EXISTS {
        return;
    }

    tauri::Builder::default()
        // 핀 사진: http://thumb.localhost/?u=<주소> 로 부르면 줄인 사진을 돌려준다
        .register_asynchronous_uri_scheme_protocol("thumb", |ctx, request, responder| {
            let cache = ctx.app_handle().path().app_cache_dir().unwrap_or_default().join("thumbs");
            let url = request.uri().query().and_then(thumb::url_of);
            std::thread::spawn(move || {
                let res = match url.and_then(|u| thumb::serve(&cache, &u)) {
                    Some((body, mime)) => tauri::http::Response::builder().header("Content-Type", mime).body(body),
                    None => tauri::http::Response::builder().status(404).body(vec![]),
                };
                responder.respond(res.unwrap());
            });
        })
        .setup(|app| {
            if let Ok(cache) = app.path().app_cache_dir() {
                std::thread::spawn(move || thumb::prune(&cache.join("thumbs")));
            }
            let dir = app.path().app_config_dir()?;
            let cfg = data::load_config(&dir);
            let rotate_wallpaper = cfg.wallpaper;
            let checks_path = dir.join("checks.json");
            let checks = Mutex::new(data::load_checks(&checks_path));
            app.manage(AppState { cfg, checks_path, checks });

            let win = app.get_webview_window("main").unwrap();
            win.show()?;
            // show() 가 창 스타일을 다시 쓰므로 그 뒤에 붙인다
            desktop::attach(HWND(win.hwnd()?.0 as _));
            // 잠금을 풀 때마다 화면에 알려 인사부터 다시 보여준다
            let handle = app.handle().clone();
            desktop::on_unlock(HWND(win.hwnd()?.0 as _), move || {
                let _ = handle.emit("unlock", ());
                if rotate_wallpaper {
                    next_wallpaper(&handle);
                }
            });
            if rotate_wallpaper {
                next_wallpaper(app.handle());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![today, set_check, place, news, weather, pins, open_link, wallpaper])
        .run(tauri::generate_context!())
        .expect("tauri 실행 실패");
}
