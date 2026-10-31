//! 큰 커버 찾기 (Gallery 테마). 크롬(유튜브)이 미디어 제어에 넘기는 커버는 150×83 이라 액자에 걸면 흐리다.
//! 제목·가수로 큰 원본을 찾고, 작은 커버와 같은 그림인지 대 본 뒤에만 넘긴다.
//! - 가로로 긴 커버(영상): 유튜브 검색 결과 앞쪽 영상들의 maxresdefault(1280×720)
//! - 정사각 커버(음반): iTunes 검색의 artworkUrl 을 1000×1000 으로
//! 대 보기: 둘 다 검은 띠를 빼고 같은 크기(32px 폭)로 줄여 색 차이 평균이 0.08 보다 작으면 같은 그림
//! (맞는 영상 0.004, 다른 영상 0.23~0.30 이었다). 찾은 것은 디스크에 둔다 (제목+가수 열쇠).
//! 작은 커버 없이 부르면(켤 때 지난 곡을 다시 걸 때) 디스크에 있는 것만 준다
use std::fs;
use std::io::Read;
use std::path::Path;
use std::time::Duration;

use image::imageops::FilterType;
use image::DynamicImage;

const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const SAME: f32 = 0.08;

pub fn find(cache: &Path, title: &str, artist: &str, thumb: Option<&str>) -> Option<String> {
    let path = cache.join(format!("{:016x}", crate::data::fnv(&format!("{title}\u{1}{artist}"))));
    if let Ok(bytes) = fs::read(&path) {
        return Some(data_url(&bytes));
    }
    let small = image::load_from_memory(&decode(thumb?.split_once(',')?.1)?).ok()?;
    let small = trim(&small);
    let wide = small.width() as f32 / small.height().max(1) as f32 > 1.3;
    let query = format!("{title} {artist}");
    let tries: [fn(&str) -> Vec<Vec<String>>; 2] = if wide { [youtube, itunes] } else { [itunes, youtube] };
    for source in tries {
        // 후보 하나에 주소가 여럿이면(같은 영상의 해상도별) 받아지는 첫 주소만 대 본다
        for urls in source(&query) {
            let Some(bytes) = urls.iter().find_map(|u| get(u)) else { continue };
            let Ok(big) = image::load_from_memory(&bytes) else { continue };
            if big.width() <= small.width() * 2 {
                continue; // 크지 않으면 바꿀 까닭이 없다
            }
            if diff(&small, &trim(&big)) < SAME {
                let _ = fs::create_dir_all(cache);
                let _ = fs::write(&path, &bytes);
                return Some(data_url(&bytes));
            }
        }
    }
    None
}

/// 유튜브 검색 결과 앞쪽 영상 세 개. 영상마다 큰 썸네일 주소를 큰 것부터 (maxres 가 없는 영상이 있다)
fn youtube(query: &str) -> Vec<Vec<String>> {
    let Some(html) = ureq::get("https://www.youtube.com/results")
        .query("search_query", query)
        .set("User-Agent", UA)
        .set("Accept-Language", "en")
        .timeout(Duration::from_secs(10))
        .call()
        .ok()
        .and_then(|r| r.into_string().ok())
    else {
        return vec![];
    };
    let mut ids: Vec<&str> = vec![];
    for part in html.split("\"videoId\":\"").skip(1) {
        let Some(id) = part.get(..11) else { continue };
        if id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') && !ids.contains(&id) {
            ids.push(id);
        }
        if ids.len() == 3 {
            break;
        }
    }
    ids.iter().map(|id| ["maxresdefault", "hq720", "sddefault"].map(|q| format!("https://i.ytimg.com/vi/{id}/{q}.jpg")).to_vec()).collect()
}

/// iTunes 검색 결과 앞쪽 곡들(겹치는 커버는 하나로, 셋까지)의 1000×1000 커버 주소
fn itunes(query: &str) -> Vec<Vec<String>> {
    let Some(v) = ureq::get("https://itunes.apple.com/search")
        .query("term", query)
        .query("entity", "song")
        .query("limit", "5")
        .timeout(Duration::from_secs(10))
        .call()
        .ok()
        .and_then(|r| r.into_string().ok())
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
    else {
        return vec![];
    };
    let mut out = vec![];
    for r in v["results"].as_array().into_iter().flatten() {
        if let Some(u) = r["artworkUrl100"].as_str() {
            let u = u.replace("100x100bb", "1000x1000bb");
            if !out.contains(&u) && out.len() < 3 {
                out.push(u);
            }
        }
    }
    out.into_iter().map(|u| vec![u]).collect()
}

fn get(url: &str) -> Option<Vec<u8>> {
    let mut bytes = vec![];
    ureq::get(url).set("User-Agent", UA).timeout(Duration::from_secs(10)).call().ok()?.into_reader().take(8_000_000).read_to_end(&mut bytes).ok()?;
    Some(bytes)
}

/// 위아래·좌우의 검은 띠(한 줄이 거의 같은 어두운 색)를 잘라 낸다
fn trim(img: &DynamicImage) -> DynamicImage {
    let g = img.to_luma8();
    let (w, h) = g.dimensions();
    let bar = |pixels: &mut dyn Iterator<Item = u8>| {
        let (mut n, mut sum, mut sq) = (0f32, 0f32, 0f32);
        for p in pixels {
            let l = p as f32;
            n += 1.0;
            sum += l;
            sq += l * l;
        }
        let m = sum / n.max(1.0);
        m < 28.0 && sq / n.max(1.0) - m * m < 40.0
    };
    let row = |y: u32| bar(&mut (0..w).map(|x| g.get_pixel(x, y)[0]));
    let col = |x: u32| bar(&mut (0..h).map(|y| g.get_pixel(x, y)[0]));
    let (mut t, mut b, mut l, mut r) = (0, h, 0, w);
    while t < h / 3 && row(t) { t += 1 }
    while b > h * 2 / 3 && row(b - 1) { b -= 1 }
    while l < w / 3 && col(l) { l += 1 }
    while r > w * 2 / 3 && col(r - 1) { r -= 1 }
    img.crop_imm(l, t, r - l, b - t)
}

/// 두 그림을 작은 쪽 비율로 32px 폭에 줄여 RGB 차이의 평균 (0~1)
fn diff(a: &DynamicImage, b: &DynamicImage) -> f32 {
    let w = 32;
    let h = ((w as f32 * a.height() as f32 / a.width().max(1) as f32).round() as u32).clamp(8, 48);
    let (x, y) = (a.resize_exact(w, h, FilterType::Triangle).to_rgb8(), b.resize_exact(w, h, FilterType::Triangle).to_rgb8());
    let total: f32 = x.as_raw().iter().zip(y.as_raw()).map(|(p, q)| (*p as f32 - *q as f32).abs() / 255.0).sum();
    total / x.as_raw().len() as f32
}

fn data_url(bytes: &[u8]) -> String {
    let mime = match image::guess_format(bytes) {
        Ok(image::ImageFormat::Png) => "image/png",
        Ok(image::ImageFormat::WebP) => "image/webp",
        _ => "image/jpeg",
    };
    format!("data:{mime};base64,{}", crate::media::base64(bytes))
}

fn decode(s: &str) -> Option<Vec<u8>> {
    let val = |c: u8| match c {
        b'A'..=b'Z' => Some(c - b'A'),
        b'a'..=b'z' => Some(c - b'a' + 26),
        b'0'..=b'9' => Some(c - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    };
    let mut out = Vec::with_capacity(s.len() * 3 / 4);
    let (mut acc, mut bits) = (0u32, 0);
    for c in s.bytes().filter(|&c| c != b'=' && !c.is_ascii_whitespace()) {
        acc = acc << 6 | val(c)? as u32;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    /// 실제 네트워크로 찾아본다: cargo test --release -- --ignored cover_live --nocapture
    #[test]
    #[ignore]
    fn cover_live() {
        let png = std::fs::read("../src/wallpapers/test-thumb.png").unwrap();
        let thumb = format!("data:image/png;base64,{}", crate::media::base64(&png));
        let dir = std::env::temp_dir().join("tp-cover-test");
        let _ = std::fs::remove_dir_all(&dir);
        let t = std::time::Instant::now();
        let got = super::find(&dir, "09. afternoon french jazz", "Jazz & Space .", Some(&thumb));
        println!("found: {:?} in {:?}", got.as_ref().map(|s| (s.len(), &s[..30])), t.elapsed());
        assert!(got.is_some());
        let again = super::find(&dir, "09. afternoon french jazz", "Jazz & Space .", None);
        assert_eq!(got, again, "디스크에서 다시 읽은 것이 같아야 한다");
        let wrong = super::find(&dir, "Kind of Blue", "Miles Davis", Some(&thumb));
        println!("wrong song -> {:?}", wrong.as_ref().map(|s| s.len()));
        assert!(wrong.is_none(), "다른 곡의 커버는 작은 커버와 달라서 버려야 한다");
    }
}
