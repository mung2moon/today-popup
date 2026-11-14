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

/// YouTube 영상 주소에서 영상 id (watch?v=, youtu.be/, shorts/, embed/). 아니면 None
fn youtube_id(src: &str) -> Option<String> {
    let rest = src.split_once("://")?.1;
    let (host, path) = rest.split_once('/').unwrap_or((rest, ""));
    let host = host.trim_start_matches("www.").trim_start_matches("m.").trim_start_matches("music.");
    let id = match host {
        "youtu.be" => path.split(['?', '&', '#', '/']).next()?,
        "youtube.com" => {
            if let Some(q) = path.strip_prefix("watch?").or_else(|| path.split_once("watch?").map(|x| x.1)) {
                q.split(['&', '#']).find_map(|kv| kv.strip_prefix("v="))?
            } else {
                let p = path.strip_prefix("shorts/").or_else(|| path.strip_prefix("embed/")).or_else(|| path.strip_prefix("live/"))?;
                p.split(['?', '&', '#', '/']).next()?
            }
        }
        _ => return None,
    };
    (id.len() == 11 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')).then(|| id.to_string())
}

fn get(url: &str) -> Option<Vec<u8>> {
    let mut bytes = vec![];
    ureq::get(url).set("User-Agent", UA).timeout(Duration::from_secs(10)).call().ok()?.into_reader().take(8_000_000).read_to_end(&mut bytes).ok()?;
    Some(bytes)
}

/// 늘 걸어 둘 그림 (설정의 Gallery 꾸미기에 적은 주소). 웹뷰는 남의 사이트 그림을 WebGL 로 읽지 못해서 여기서 받아 data: 주소로 넘긴다.
/// - `http(s)://…` 는 받아서 디스크에 둔다 (열쇠 = 주소. 일주일 뒤 지워지면 다시 받는다)
/// - 그 밖의 것은 이 PC 의 파일 경로로 읽는다 (`file:///…`, 따옴표로 감싼 경로도. 파일이 바뀔 수 있어 디스크에 따로 두지 않는다)
/// 긴 변이 1600px 을 넘거나 JPEG·PNG·WebP 가 아니면 긴 변 1600px JPEG 로 줄인다 (그림은 512px 로 그려져 걸린다). 그림이 아니면 None
pub fn pin(cache: &Path, src: &str) -> Option<String> {
    const LONG: u32 = 1600;
    let src = src.trim().trim_matches('"');
    let web = src.starts_with("http://") || src.starts_with("https://");
    let path = cache.join(format!("{:016x}", crate::data::fnv(src)));
    if web {
        if let Ok(bytes) = fs::read(&path) {
            return Some(data_url(&bytes));
        }
    }
    let mut bytes = vec![];
    let mut letterbox = false;
    if let Some(id) = youtube_id(src) {
        // YouTube 영상 주소: 페이지가 아니라 그 영상의 썸네일을 건다. 큰 것부터, 없으면 작은 것 (hqdefault 는 위아래 검은 띠가 있어 잘라 낸다)
        bytes = ["maxresdefault", "hq720", "sddefault", "hqdefault"].iter().find_map(|q| {
            let b = get(&format!("https://i.ytimg.com/vi/{id}/{q}.jpg"))?;
            letterbox = *q != "maxresdefault" && *q != "hq720";
            image::load_from_memory(&b).ok().filter(|i| i.width() > 120).map(|_| b)   // 없는 크기는 120px 회색 그림이 온다
        })?;
    } else if web {
        ureq::get(src).set("User-Agent", UA).timeout(Duration::from_secs(20)).call().ok()?.into_reader().take(40_000_000).read_to_end(&mut bytes).ok()?;
    } else {
        let file = src.strip_prefix("file:///").unwrap_or(src);
        fs::File::open(file).ok()?.take(40_000_000).read_to_end(&mut bytes).ok()?;
    }
    let mut img = image::load_from_memory(&bytes).ok()?; // 그림이 아니면 여기서 끝난다
    if letterbox {
        img = trim(&img);
        bytes.clear(); // 잘랐으니 다시 담는다 (아래에서 JPEG 로)
    }
    let keep = !bytes.is_empty() && matches!(image::guess_format(&bytes), Ok(image::ImageFormat::Jpeg | image::ImageFormat::Png | image::ImageFormat::WebP));
    let out = if keep && img.width().max(img.height()) <= LONG {
        bytes
    } else {
        let mut jpg = vec![];
        let small = if img.width().max(img.height()) > LONG { img.resize(LONG, LONG, FilterType::Triangle) } else { img };
        small.to_rgb8().write_with_encoder(image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpg, 90)).ok()?;
        jpg
    };
    if web {
        let _ = fs::create_dir_all(cache);
        let _ = fs::write(&path, &out);
    }
    Some(data_url(&out))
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
    /// YouTube 주소 꼴마다 영상 id 를 뽑고, 다른 주소는 None
    #[test]
    fn youtube_ids() {
        let id = |s| super::youtube_id(s);
        assert_eq!(id("https://www.youtube.com/watch?v=JQvc-Gkwhow").as_deref(), Some("JQvc-Gkwhow"));
        assert_eq!(id("https://www.youtube.com/watch?v=ylGjvwXV3HA&list=RDylGjvwXV3HA").as_deref(), Some("ylGjvwXV3HA"));
        assert_eq!(id("https://m.youtube.com/watch?feature=share&v=Tu7oq3VNgpY").as_deref(), Some("Tu7oq3VNgpY"));
        assert_eq!(id("https://youtu.be/4Hvvltt7d-U?si=abc").as_deref(), Some("4Hvvltt7d-U"));
        assert_eq!(id("https://www.youtube.com/shorts/TmxqwwLEHyE").as_deref(), Some("TmxqwwLEHyE"));
        assert_eq!(id("https://example.com/watch?v=JQvc-Gkwhow"), None);
        assert_eq!(id("C:\\pics\\a.jpg"), None);
    }
    /// YouTube 영상 주소를 걸면 썸네일이 온다 (인터넷이 필요해 따로 돌린다: cargo test --release -- --ignored pin_youtube)
    #[test]
    #[ignore]
    fn pin_youtube() {
        let dir = std::env::temp_dir().join("tp-pin-yt");
        let _ = std::fs::remove_dir_all(&dir);
        for u in ["https://www.youtube.com/watch?v=JQvc-Gkwhow", "https://www.youtube.com/watch?v=ylGjvwXV3HA&list=RDylGjvwXV3HA", "https://youtu.be/4Hvvltt7d-U"] {
            let d = super::pin(&dir, u).expect(u);
            assert!(d.starts_with("data:image/"), "{u}");
        }
    }
    /// 늘 걸어 둘 그림: 이 PC 의 파일은 읽히고, 그림이 아닌 파일·없는 파일은 None
    #[test]
    fn pin_local_file() {
        let dir = std::env::temp_dir().join("tp-pin-test");
        let _ = std::fs::remove_dir_all(&dir);
        let file = std::env::temp_dir().join("tp-pin-test-small.png");
        image::RgbImage::from_pixel(40, 30, image::Rgb([200, 120, 40])).save(&file).unwrap();
        let png = file.to_string_lossy().to_string();
        let got = super::pin(&dir, &png).expect("png 파일은 읽혀야 한다");
        assert!(got.starts_with("data:image/png;base64,"), "{}", &got[..40]);
        assert_eq!(super::pin(&dir, &format!("\"{png}\"")), Some(got), "따옴표로 감싼 경로도 같다");
        // 큰 그림은 긴 변 1600px JPEG 로 줄인다
        let big = std::env::temp_dir().join("tp-pin-test-big.png");
        image::RgbImage::from_pixel(2400, 1200, image::Rgb([30, 60, 90])).save(&big).unwrap();
        let got = super::pin(&dir, &big.to_string_lossy()).unwrap();
        assert!(got.starts_with("data:image/jpeg;base64,"));
        let img = image::load_from_memory(&super::decode(got.split_once(',').unwrap().1).unwrap()).unwrap();
        assert_eq!((img.width(), img.height()), (1600, 800));
        assert!(super::pin(&dir, concat!(env!("CARGO_MANIFEST_DIR"), "/Cargo.toml")).is_none(), "그림이 아닌 파일");
        assert!(super::pin(&dir, "C:/no/such/file.jpg").is_none());
        assert!(!dir.exists(), "파일 경로는 디스크에 따로 두지 않는다");
        let _ = std::fs::remove_file(&file);
        let _ = std::fs::remove_file(&big);
    }

    /// 주소로 받기 (미리보기 서버가 떠 있을 때): cargo test --release -- --ignored pin_http --nocapture
    /// 큰 사진(내 PC 에만 있는 livery.jpg)이 1600px JPEG 로 줄고, 두 번째는 디스크에서 같은 것을 읽는다. 그림이 아닌 주소는 None
    #[test]
    #[ignore]
    fn pin_http() {
        let base = std::env::var("PIN_BASE").unwrap_or("http://localhost:8766".into());
        let dir = std::env::temp_dir().join("tp-pin-http-test");
        let _ = std::fs::remove_dir_all(&dir);
        let got = super::pin(&dir, &format!("{base}/wallpapers/livery.jpg")).expect("받아져야 한다");
        let bytes = super::decode(got.split_once(',').unwrap().1).unwrap();
        let img = image::load_from_memory(&bytes).unwrap();
        println!("{} bytes, {}x{}", bytes.len(), img.width(), img.height());
        assert_eq!(img.width().max(img.height()), 1600);
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1, "받은 것을 디스크에 둔다");
        assert_eq!(super::pin(&dir, &format!("{base}/wallpapers/livery.jpg")), Some(got));
        assert!(super::pin(&dir, &format!("{base}/wall.html")).is_none(), "그림이 아닌 주소");
        assert!(super::pin(&dir, &format!("{base}/no-such.jpg")).is_none());
    }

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
