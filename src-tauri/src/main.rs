#![windows_subsystem = "windows"]

mod cover;
mod data;
mod desktop;
mod extra;
mod media;
mod news;
mod thumb;

/// 언제 왜 꺼졌는지 남긴다: %LOCALAPPDATA%/dev.mung2moon.today-popup/today-popup.log
/// (2026-10-06 밤사이 위젯이 크래시 기록 없이 사라져 원인을 알 수 없었다)
mod log {
    use std::io::Write;

    pub fn line(msg: &str) {
        // 작업 스케줄러로 띄우면 LOCALAPPDATA 환경 변수가 없어서, Windows 에 폴더 위치를 직접 묻는다
        let Some(base) = local_app_data() else { return };
        let dir = base.join("dev.mung2moon.today-popup");
        let _ = std::fs::create_dir_all(&dir);
        let t = unsafe { windows::Win32::System::SystemInformation::GetLocalTime() };
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("today-popup.log")) {
            let _ = writeln!(f, "{:04}-{:02}-{:02} {:02}:{:02}:{:02} {msg}", t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute, t.wSecond);
        }
    }

    fn local_app_data() -> Option<std::path::PathBuf> {
        use windows::Win32::UI::Shell::{FOLDERID_LocalAppData, SHGetKnownFolderPath, KF_FLAG_DEFAULT};
        unsafe {
            let p = SHGetKnownFolderPath(&FOLDERID_LocalAppData, KF_FLAG_DEFAULT, None).ok()?;
            let s = p.to_string().ok();
            windows::Win32::System::Com::CoTaskMemFree(Some(p.0 as _));
            s.map(Into::into)
        }
    }
}

use std::path::PathBuf;
use std::sync::Mutex;

use tauri::{Emitter, Manager, State, WebviewWindow};
use windows::core::w;
use windows::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS, HWND};
use windows::Win32::System::Threading::CreateMutexW;

struct AppState {
    /// 설정 창에서 바꾸면 통째로 갈아 끼운다
    cfg: Mutex<data::Config>,
    cfg_dir: PathBuf,
    checks_path: PathBuf,
    checks: Mutex<data::Checks>,
}

#[tauri::command]
fn today(state: State<AppState>) -> data::Today {
    data::today(&state.cfg.lock().unwrap(), &state.checks.lock().unwrap())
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
    let queries = state.cfg.lock().unwrap().news.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || news::fetch(&queries)).await.unwrap_or_default())
}

#[tauri::command]
async fn weather(state: State<'_, AppState>) -> Result<Option<extra::Weather>, ()> {
    let place = state.cfg.lock().unwrap().weather.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || extra::weather(&place)).await.ok().flatten())
}

/// 설정 창: 날씨 지역을 이름으로 찾는다
#[tauri::command]
async fn find_place(query: String) -> Result<Vec<extra::Found>, ()> {
    Ok(tauri::async_runtime::spawn_blocking(move || extra::find_place(&query)).await.unwrap_or_default())
}

/// 설정 창: WORKLOG 파일이나 프로젝트 폴더를 기본 앱으로 연다. 설정에 적힌 두 곳만 연다
#[tauri::command]
fn open_path(state: State<AppState>, which: String) {
    let cfg = state.cfg.lock().unwrap();
    let p = match which.as_str() {
        "worklog" => cfg.worklog.clone(),
        "projects" => cfg.projects_dir.clone(),
        _ => return,
    };
    if p.exists() {
        let _ = std::process::Command::new("explorer").arg(&p).spawn();
    }
}

/// 핀 보드: 디자인 피드의 page 쪽 기사 전부 (이미지 있는 것)
#[tauri::command]
async fn pins(state: State<'_, AppState>, page: u32) -> Result<Vec<extra::Pick>, ()> {
    let feeds = state.cfg.lock().unwrap().picks.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || extra::pins(&feeds, page)).await.unwrap_or_default())
}

/// 아이콘 뒤 배경 창을 만든다. 위젯이 처음 내려온 뒤 화면이 부른다
/// (두 창을 동시에 만들면 위젯 화면이 가끔 시작하지 못했다: 4번 중 2번)
#[tauri::command]
async fn start_wall(app: tauri::AppHandle) -> Result<(), String> {
    if app.get_webview_window("wall").is_some() || !app.state::<AppState>().cfg.lock().unwrap().wall {
        return Ok(());
    }
    let cfg = app.config().app.windows.iter().find(|w| w.label == "wall").ok_or("wall 설정 없음")?.clone();
    let wall = tauri::WebviewWindowBuilder::from_config(&app, &cfg).map_err(|e| e.to_string())?.build().map_err(|e| e.to_string())?;
    let mon = wall.primary_monitor().map_err(|e| e.to_string())?.ok_or("모니터 없음")?;
    wall.show().map_err(|e| e.to_string())?;
    let (p, sz) = (*mon.position(), *mon.size());
    let wall_hwnd = HWND(wall.hwnd().map_err(|e| e.to_string())?.0 as _);
    desktop::attach_wall(wall_hwnd, p.x, p.y, sz.width as i32, sz.height as i32);
    let main_hwnd = app.get_webview_window("main").and_then(|w| w.hwnd().ok()).map(|h| h.0 as isize).unwrap_or(0);
    watch_desktop(app.clone(), p, sz, [main_hwnd, wall_hwnd.0 as isize]);
    Ok(())
}

/// 아이콘 뒤 배경을 끈다 (설정 창). 배경 창이 없어지면 watch_desktop 스레드도 끝난다
#[tauri::command]
fn stop_wall(app: tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("wall") {
        let _ = w.destroy();
    }
}

/// 화면 오른쪽 위 구석의 설정 손잡이 창 (corner.html). Gallery 는 위젯에 손잡이가 없어서 이 테마일 때만 만들고, 아니면 없앤다.
/// 창을 만드는 명령은 async 여야 한다 (동기 명령에서 만들면 Windows 에서 멈춘다)
#[tauri::command]
async fn corner(app: tauri::AppHandle, show: bool) -> Result<(), String> {
    let have = app.get_webview_window("corner");
    if !show {
        if let Some(w) = have {
            let _ = w.destroy();
        }
        return Ok(());
    }
    if have.is_some() {
        return Ok(());
    }
    let cfg = app.config().app.windows.iter().find(|w| w.label == "corner").ok_or("corner 설정 없음")?.clone();
    let win = tauri::WebviewWindowBuilder::from_config(&app, &cfg).map_err(|e| e.to_string())?.build().map_err(|e| e.to_string())?;
    let mon = win.primary_monitor().map_err(|e| e.to_string())?.ok_or("모니터 없음")?;
    win.show().map_err(|e| e.to_string())?;
    let hwnd = HWND(win.hwnd().map_err(|e| e.to_string())?.0 as _);
    desktop::attach(hwnd);
    let s = (44.0 * mon.scale_factor()).round() as i32;
    desktop::place(hwnd, mon.position().x + mon.size().width as i32 - s, mon.position().y, s, s);
    Ok(())
}

/// 설정 창이 지금 설정을 받아 간다
#[tauri::command]
fn get_config(state: State<AppState>) -> data::Config {
    state.cfg.lock().unwrap().clone()
}

/// 설정 창에서 바꾼 설정을 저장하고 바로 쓴다
#[tauri::command]
fn save_config(state: State<AppState>, cfg: data::Config) -> Result<(), String> {
    data::save_config(&state.cfg_dir, &cfg).map_err(|e| e.to_string())?;
    *state.cfg.lock().unwrap() = cfg;
    Ok(())
}

/// 지금 재생 중인 음악. `have` 는 화면이 가진 곡 열쇠 (같으면 썸네일을 빼고 보낸다)
#[tauri::command]
async fn now_playing(have: String) -> Result<Option<media::NowPlaying>, ()> {
    Ok(tauri::async_runtime::spawn_blocking(move || media::now(&have)).await.ok().flatten())
}

/// 큰 커버 (Gallery 테마). 제목·가수로 찾아 작은 커버와 같은 그림일 때만 data: 주소로. 못 찾으면 None
#[tauri::command]
async fn cover_art(app: tauri::AppHandle, title: String, artist: String, thumb: Option<String>) -> Result<Option<String>, ()> {
    let cache = app.path().app_cache_dir().unwrap_or_default().join("covers");
    Ok(tauri::async_runtime::spawn_blocking(move || cover::find(&cache, &title, &artist, thumb.as_deref())).await.ok().flatten())
}

/// 늘 걸어 둘 그림 (Gallery 꾸미기에 적은 주소나 파일 경로) 을 data: 주소로. 못 읽으면 None
#[tauri::command]
async fn gallery_pin(app: tauri::AppHandle, src: String) -> Result<Option<String>, ()> {
    let cache = app.path().app_cache_dir().unwrap_or_default().join("pins");
    Ok(tauri::async_runtime::spawn_blocking(move || cover::pin(&cache, &src)).await.ok().flatten())
}

/// Gallery 에 마지막으로 건 그림 (곡 정보 + 그림 data: 주소). 켰을 때 아무것도 안 틀고 있으면 이것을 다시 건다.
/// 웹뷰 저장소(localStorage)에 두면 저장소가 비거나, 작은 썸네일만 건 곡은 다시 켤 때 그림을 못 찾아 액자가 사라졌다
#[tauri::command]
fn gallery_last_save(app: tauri::AppHandle, last: serde_json::Value) {
    let dir = app.path().app_cache_dir().unwrap_or_default();
    let (tmp, path) = (dir.join("gallery-last.json.tmp"), dir.join("gallery-last.json"));
    let _ = std::fs::create_dir_all(&dir);
    // 임시 파일에 다 쓴 뒤 이름을 바꾼다: 쓰는 도중에 앱이 꺼져도 앞의 기록이 남는다
    if std::fs::write(&tmp, last.to_string()).is_ok() {
        let _ = std::fs::rename(&tmp, &path);
    }
}

#[tauri::command]
fn gallery_last(app: tauri::AppHandle) -> Option<serde_json::Value> {
    let path = app.path().app_cache_dir().ok()?.join("gallery-last.json");
    serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()
}

/// Gallery 의 할 일 액자에 내가 직접 적은 할 일과 내린 액자 ({ todos: [{ id, text, done }], hung: { todo: false, ... } }).
/// WORKLOG 의 할 일과는 따로 앱 데이터 폴더에 둔다 (캐시가 아니라 지워지면 안 되는 것)
#[tauri::command]
fn gallery_notes(app: tauri::AppHandle) -> Option<serde_json::Value> {
    let path = app.path().app_data_dir().ok()?.join("gallery-notes.json");
    serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()
}

#[tauri::command]
fn gallery_notes_save(app: tauri::AppHandle, notes: serde_json::Value) -> Result<(), String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let (tmp, path) = (dir.join("gallery-notes.json.tmp"), dir.join("gallery-notes.json"));
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, notes.to_string()).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

#[tauri::command]
async fn media_control(action: String) {
    let _ = tauri::async_runtime::spawn_blocking(move || media::control(&action)).await;
}

#[tauri::command]
fn open_link(link: String) {
    news::open(&link);
}

/// Gallery 할 일 판이 열리면 켜고 닫히면 끈다: 켜진 동안 위젯 창 밖을 누르면 'outside-click' 이 온다
#[tauri::command]
fn watch_outside(on: bool) {
    desktop::watch_outside(on);
}

/// Glass: 테마가 켜져 있는 동안 커서 자리를 배경 창에 알린다 (glass.js 가 켜고 끈다)
#[tauri::command]
fn watch_pointer(on: bool) {
    desktop::watch_pointer(on);
}

/// 창을 주 모니터 위쪽 가운데에 둔다. 크기는 논리 픽셀(CSS px).
/// 숨김 상태에서는 작게 줄여 바탕화면 클릭을 덜 가로챈다.
#[tauri::command]
fn place(window: WebviewWindow, width: f64, height: f64, right: Option<bool>) -> Result<(), String> {
    let mon = window.primary_monitor().map_err(|e| e.to_string())?.ok_or("모니터 없음")?;
    let k = mon.scale_factor();
    let (w, h) = ((width * k).round() as i32, (height * k).round() as i32);
    // 보통은 화면 위 가운데. right 면 오른쪽 위 (설정 서랍)
    let x = mon.position().x + if right.unwrap_or(false) { mon.size().width as i32 - w } else { (mon.size().width as i32 - w) / 2 };
    let hwnd = window.hwnd().map_err(|e| e.to_string())?;
    desktop::place(HWND(hwnd.0 as _), x, mon.position().y, w, h);
    Ok(())
}

/// 배경 창에 알린다: 바탕화면이 보이는지, 배터리인지 (2번/초, 바뀔 때만).
/// 배경은 가려지면 움직임을 멈추고, 배터리면 계속 도는 것만 멈춘다
fn watch_desktop(app: tauri::AppHandle, pos: tauri::PhysicalPosition<i32>, size: tauri::PhysicalSize<u32>, own: [isize; 2]) {
    use windows::Win32::Foundation::RECT;
    let mon = RECT { left: pos.x, top: pos.y, right: pos.x + size.width as i32, bottom: pos.y + size.height as i32 };
    std::thread::spawn(move || {
        let own = own.map(|h| HWND(h as _));
        let (mut last_vis, mut last_bat) = (None, None);
        loop {
            if app.get_webview_window("wall").is_none() {
                return;                                 // 설정에서 배경을 껐다
            }
            let vis = desktop::desktop_visible(mon, &own);
            if last_vis != Some(vis) {
                last_vis = Some(vis);
                let _ = app.emit_to("wall", "wall-visible", vis);
            }
            let bat = desktop::on_battery();
            if last_bat != Some(bat) {
                last_bat = Some(bat);
                let _ = app.emit_to("wall", "wall-battery", bat);
            }
            std::thread::sleep(std::time::Duration::from_millis(500));
        }
    });
}

fn main() {
    // 하나만 띄운다: 이미 떠 있으면 바로 끝낸다.
    // 두 개가 겹쳐 뜨면 테마가 서로 달라지고, 하나를 숨겼을 때 다른 하나가 잔상처럼 보인다
    let _single = unsafe { CreateMutexW(None, true, w!(r"Local\today-popup")) };
    if unsafe { GetLastError() } == ERROR_ALREADY_EXISTS {
        return;
    }

    log::line("시작");
    std::panic::set_hook(Box::new(|info| log::line(&format!("패닉: {info}"))));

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
                std::thread::spawn(move || {
                    thumb::prune(&cache.join("thumbs"));
                    thumb::prune(&cache.join("covers"));
                    thumb::prune(&cache.join("pins"));
                });
            }
            let dir = app.path().app_config_dir()?;
            let cfg = data::load_config(&dir);
            let checks_path = dir.join("checks.json");
            let checks = Mutex::new(data::load_checks(&checks_path));
            app.manage(AppState { cfg: Mutex::new(cfg), cfg_dir: dir, checks_path, checks });

            let win = app.get_webview_window("main").unwrap();
            win.show()?;
            // show() 가 창 스타일을 다시 쓰므로 그 뒤에 붙인다
            desktop::attach(HWND(win.hwnd()?.0 as _));
            // 잠금을 풀 때마다 화면에 알려 인사부터 다시 보여준다
            let handle = app.handle().clone();
            desktop::on_unlock(HWND(win.hwnd()?.0 as _), move || {
                let _ = handle.emit("unlock", ());
            });
            // Satellite: 바탕화면 위 휠 → 배경 창 (satellite.js 가 블랙홀과의 거리를 바꾼다). 브라우저처럼 아래로 굴리면 +
            let handle = app.handle().clone();
            desktop::on_desktop_wheel(move |d| {
                let _ = handle.emit("wall-wheel", -(d as f64));
            });
            // Satellite 거리 다이얼: 휠로 돌려 둔 거리는 바탕화면을 누를 때 적용한다
            let handle = app.handle().clone();
            desktop::on_desktop_click(move || {
                let _ = handle.emit("wall-click", ());
            });
            // Glass: 커서 자리 (화면 픽셀) → 배경 창. 유리 뒤로 지나가는 커서를 그린다
            let handle = app.handle().clone();
            desktop::on_pointer(move |x, y| {
                let _ = handle.emit("wall-pointer", (x, y));
            });
            // Gallery 할 일 판: 열려 있는 동안 위젯 창 밖을 누르면 닫으라고 알린다 (gallery-frames.js)
            let handle = app.handle().clone();
            desktop::on_outside_click(HWND(win.hwnd()?.0 as _), move || {
                let _ = handle.emit_to("main", "outside-click", ());
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![today, set_check, place, news, weather, pins, open_link, start_wall, stop_wall, corner, get_config, save_config, find_place, open_path, now_playing, cover_art, gallery_pin, gallery_last_save, gallery_last, gallery_notes, gallery_notes_save, media_control, watch_outside, watch_pointer])
        .build(tauri::generate_context!())
        .expect("tauri 실행 실패")
        .run(|_, event| match event {
            tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::Destroyed, .. } => log::line(&format!("창 파괴: {label}")),
            tauri::RunEvent::ExitRequested { code, .. } => log::line(&format!("종료 요청 (code {code:?})")),
            tauri::RunEvent::Exit => log::line("종료"),
            _ => {}
        });
}
