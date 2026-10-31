//! 지금 재생 중인 음악: Windows 의 미디어 제어(GlobalSystemMediaTransportControls)에서 읽는다.
//! 유튜브(Chrome·Edge), Spotify 등이 재생하면 볼륨 팝업에 뜨는 그 정보다. 버튼(재생/일시정지·이전·다음)도 여기로 보낸다.
use serde::Serialize;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session, GlobalSystemMediaTransportControlsSessionManager as Manager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::Storage::Streams::DataReader;

#[derive(Serialize, Default)]
pub struct NowPlaying {
    /// 곡이 바뀌었는지 화면이 알아보는 열쇠 (제목 + 아티스트 + 앱)
    pub key: String,
    pub title: String,
    pub artist: String,
    /// "Chrome", "Spotify" 처럼 짧게
    pub app: String,
    pub playing: bool,
    /// 초. 모르면 0
    pub position: f64,
    pub duration: f64,
    /// 화면이 가진 열쇠와 다를 때만 담는다 (data: 주소). 같은 곡이면 매번 보내지 않는다
    pub thumb: Option<String>,
}

fn session() -> Option<Session> {
    let mgr = Manager::RequestAsync().ok()?.get().ok()?;
    mgr.GetCurrentSession().ok()
}

/// 재생 중인 것이 없으면 None. `have` 는 화면이 이미 가진 곡 열쇠 (같으면 썸네일을 다시 읽지 않는다)
pub fn now(have: &str) -> Option<NowPlaying> {
    let s = session()?;
    let p = s.TryGetMediaPropertiesAsync().ok()?.get().ok()?;
    let title = p.Title().ok()?.to_string();
    if title.is_empty() {
        return None;
    }
    let artist = p.Artist().map(|a| a.to_string()).unwrap_or_default();
    let app = app_name(&s.SourceAppUserModelId().map(|a| a.to_string()).unwrap_or_default());
    let playing = s.GetPlaybackInfo().and_then(|i| i.PlaybackStatus()).map(|st| st == Status::Playing).unwrap_or(false);
    // TimeSpan 은 100ns 단위
    let (position, duration) = s
        .GetTimelineProperties()
        .map(|t| {
            let pos = t.Position().map(|d| d.Duration as f64 / 1e7).unwrap_or(0.0);
            let end = t.EndTime().map(|d| d.Duration as f64 / 1e7).unwrap_or(0.0);
            (pos, end)
        })
        .unwrap_or((0.0, 0.0));
    let key = format!("{title}\u{1}{artist}\u{1}{app}");
    let thumb = if key == have { None } else { thumbnail(&p) };
    Some(NowPlaying { key, title, artist, app, playing, position, duration, thumb })
}

fn thumbnail(p: &windows::Media::Control::GlobalSystemMediaTransportControlsSessionMediaProperties) -> Option<String> {
    let stream = p.Thumbnail().ok()?.OpenReadAsync().ok()?.get().ok()?;
    let size = stream.Size().ok()? as u32;
    if size == 0 || size > 8_000_000 {
        return None;
    }
    let mime = stream.ContentType().map(|c| c.to_string()).unwrap_or_default();
    let reader = DataReader::CreateDataReader(&stream).ok()?;
    reader.LoadAsync(size).ok()?.get().ok()?;
    let mut buf = vec![0u8; size as usize];
    reader.ReadBytes(&mut buf).ok()?;
    let mime = if mime.starts_with("image/") { mime } else { "image/png".into() };
    Some(format!("data:{mime};base64,{}", base64(&buf)))
}

/// 재생/일시정지·이전·다음
pub fn control(action: &str) {
    let Some(s) = session() else { return };
    let _ = match action {
        "toggle" => s.TryTogglePlayPauseAsync().and_then(|a| a.get()),
        "next" => s.TrySkipNextAsync().and_then(|a| a.get()),
        "prev" => s.TrySkipPreviousAsync().and_then(|a| a.get()),
        _ => return,
    };
}

/// "Chrome.exe", "308046B0AF4A39CB" 같은 앱 ID 를 사람이 읽는 이름으로
fn app_name(id: &str) -> String {
    let l = id.to_lowercase();
    for (k, v) in [("chrome", "Chrome"), ("msedge", "Edge"), ("spotify", "Spotify"), ("firefox", "Firefox"), ("whale", "Whale"), ("melon", "Melon")] {
        if l.contains(k) {
            return v.into();
        }
    }
    id.rsplit(['\\', '!']).next().unwrap_or(id).trim_end_matches(".exe").to_string()
}

pub(crate) fn base64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for c in data.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            out.push(if i <= c.len() { T[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' });
        }
    }
    out
}
