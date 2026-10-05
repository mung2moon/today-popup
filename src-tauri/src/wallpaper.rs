//! 바탕화면 사진 순환: 켤 때와 잠금을 풀 때마다 다음 사진으로 바꾼다.
//!
//! 사진은 Windows Spotlight(잠금화면 사진, 4K)에서 받고, 막히면 Bing 오늘의 사진으로 받는다.
//! 받은 사진은 캐시 폴더에 쌓아 두고 차례로 돌린다. 인터넷이 끊겨도 쌓인 사진으로 순환한다.
//! Spotlight 주소는 공개 API 가 아니라 Windows 가 쓰는 주소라서 언젠가 바뀔 수 있다.
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use std::os::windows::ffi::OsStrExt;
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_APARTMENTTHREADED};
use windows::Win32::UI::Shell::{DesktopWallpaper, IDesktopWallpaper, DWPOS_FILL};
use windows::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, SPIF_SENDCHANGE, SPIF_UPDATEINIFILE, SPI_SETDESKWALLPAPER};

/// 안 본 사진이 이보다 적으면 더 받는다
const AHEAD: usize = 4;
/// 이보다 많으면 이미 본 오래된 사진부터 지운다
const KEEP: usize = 40;

const SPOTLIGHT: &str = "https://fd.api.iris.microsoft.com/v4/api/selection?placement=88000820&bcnt=4&country=US&locale=en-US&fmt=json";
const BING: &str = "https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=8&mkt=en-US";

#[derive(Serialize, Deserialize, Clone)]
pub struct Photo {
    pub file: String,
    pub title: String,
}

#[derive(Serialize, Deserialize, Default)]
struct Index {
    items: Vec<Photo>,
    /// 지금 바탕화면에 깔린 사진의 자리
    pos: usize,
}

/// 켤 때와 잠금 해제가 겹쳐도 한 번에 하나만 돈다
static BUSY: Mutex<()> = Mutex::new(());

/// 다음 사진으로 바꾸고 그 사진을 돌려준다. 바꿀 사진이 없으면 None
pub fn rotate(dir: &Path) -> Option<Photo> {
    let _lock = BUSY.lock().ok()?;
    let _ = fs::create_dir_all(dir);
    let mut idx = load(dir);
    if idx.items.is_empty() {
        refill(dir, &mut idx); // 처음 켤 때: 받고 나서 바로 깐다
        idx.pos = idx.items.len().saturating_sub(1); // 아래에서 0 번으로 넘어가게
    }
    if idx.items.is_empty() {
        return None;
    }
    idx.pos = (idx.pos + 1) % idx.items.len();
    let photo = idx.items[idx.pos].clone();
    let _ = set(&dir.join(&photo.file));
    save(dir, &idx);

    // 다음 차례를 미리 받아 둔다 (바꾸는 일은 기다리지 않게 먼저 끝냈다)
    if idx.items.len() - 1 - idx.pos < AHEAD {
        refill(dir, &mut idx);
        prune(dir, &mut idx);
        save(dir, &idx);
    }
    Some(photo)
}

/// 지금 깔린 사진 (화면에 제목을 보여줄 때)
pub fn current(dir: &Path) -> Option<Photo> {
    let idx = load(dir);
    idx.items.get(idx.pos).cloned()
}

fn set(path: &Path) -> windows::core::Result<()> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        // 맞춤 방식만 COM 으로 '채우기'. 사진 지정은 IDesktopWallpaper::SetWallpaper 가
        // 이 PC(26200)에서 있는 파일도 '찾을 수 없음'(0x80070002)을 내서 예전 방식으로 한다
        if let Ok(wp) = CoCreateInstance::<_, IDesktopWallpaper>(&DesktopWallpaper, None, CLSCTX_ALL) {
            let _ = wp.SetPosition(DWPOS_FILL);
        }
        let wide: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
        SystemParametersInfoW(SPI_SETDESKWALLPAPER, 0, Some(wide.as_ptr() as *mut _), SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)
    }
}

fn refill(dir: &Path, idx: &mut Index) {
    let mut found = spotlight();
    if found.is_empty() {
        found = bing();
    }
    for (url, title) in found {
        let file = format!("{:016x}.jpg", crate::data::fnv(&url));
        if idx.items.iter().any(|p| p.file == file) {
            continue;
        }
        if download(&url, &dir.join(&file)) {
            idx.items.push(Photo { file, title });
        }
    }
}

/// (사진 주소, 제목)
fn spotlight() -> Vec<(String, String)> {
    let Some(body) = crate::extra::get(SPOTLIGHT) else { return vec![] };
    let Ok(v) = serde_json::from_str::<serde_json::Value>(&body) else { return vec![] };
    v["batchrsp"]["items"].as_array().into_iter().flatten()
        .filter_map(|it| {
            let ad: serde_json::Value = serde_json::from_str(it["item"].as_str()?).ok()?;
            let ad = &ad["ad"];
            Some((ad["landscapeImage"]["asset"].as_str()?.to_string(), ad["title"].as_str().unwrap_or("").to_string()))
        })
        .collect()
}

fn bing() -> Vec<(String, String)> {
    let Some(body) = crate::extra::get(BING) else { return vec![] };
    let Ok(v) = serde_json::from_str::<serde_json::Value>(&body) else { return vec![] };
    v["images"].as_array().into_iter().flatten()
        .filter_map(|i| Some((format!("https://www.bing.com{}_UHD.jpg", i["urlbase"].as_str()?), i["title"].as_str().unwrap_or("").to_string())))
        .collect()
}

/// 다 받은 뒤에 이름을 바꿔서, 받다 끊긴 파일이 사진으로 깔리지 않게 한다
fn download(url: &str, path: &PathBuf) -> bool {
    let Ok(res) = ureq::get(url).timeout(Duration::from_secs(60)).call() else { return false };
    let mut bytes = vec![];
    if res.into_reader().take(40_000_000).read_to_end(&mut bytes).is_err() || bytes.len() < 50_000 {
        return false;
    }
    let tmp = path.with_extension("part");
    fs::write(&tmp, &bytes).is_ok() && fs::rename(&tmp, path).is_ok()
}

/// 이미 본 오래된 사진부터 지워 KEEP 장만 남긴다
fn prune(dir: &Path, idx: &mut Index) {
    while idx.items.len() > KEEP && idx.pos > 0 {
        let old = idx.items.remove(0);
        let _ = fs::remove_file(dir.join(old.file));
        idx.pos -= 1;
    }
}

fn load(dir: &Path) -> Index {
    let mut idx: Index = fs::read_to_string(dir.join("index.json")).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    idx.items.retain(|p| dir.join(&p.file).exists()); // 지워진 파일은 뺀다
    if idx.pos >= idx.items.len() {
        idx.pos = 0;
    }
    idx
}

fn save(dir: &Path, idx: &Index) {
    let _ = fs::write(dir.join("index.json"), serde_json::to_string_pretty(idx).unwrap_or_default());
}

#[cfg(test)]
mod tests {
    // 네트워크 필요: cargo test wallpaper_sources -- --ignored --nocapture
    #[test]
    #[ignore]
    fn wallpaper_sources() {
        println!("spotlight {:?}", super::spotlight().first());
        println!("bing {:?}", super::bing().first());
    }

    // 바탕화면이 실제로 바뀐다: cargo test wallpaper_set -- --ignored --nocapture
    #[test]
    #[ignore]
    fn wallpaper_set() {
        let dir = std::path::PathBuf::from(std::env::var("LOCALAPPDATA").unwrap()).join("dev.mung2moon.today-popup").join("wallpapers");
        let idx = super::load(&dir);
        println!("{:?}", super::set(&dir.join(&idx.items[3].file)));
    }
}
