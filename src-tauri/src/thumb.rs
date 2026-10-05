//! 핀 사진 줄이기: 폭이 600px 넘는 사진은 520px 폭 JPEG 로 줄여 넘긴다.
//! 화면에는 260px(배율 2배면 520px)로만 보이는데, Yanko 같은 곳은 1280px 원본을 보내
//! 사진 한 장이 메모리에서 5MB 가까이 된다. 결과는 디스크에 두어 다시 받지 않는다.
use std::fs;
use std::io::{Cursor, Read};
use std::path::Path;
use std::time::{Duration, SystemTime};

use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::ImageReader;

const KEEP_UNDER: u32 = 600;
const TARGET_W: u32 = 520;
const CACHE_DAYS: u64 = 7;

/// (본문, MIME). 받을 수 없으면 None
pub fn serve(cache: &Path, url: &str) -> Option<(Vec<u8>, String)> {
    let path = cache.join(format!("{:016x}", crate::data::fnv(url)));
    if let Ok(bytes) = fs::read(&path) {
        return Some((bytes.clone(), mime(&bytes)));
    }
    let mut bytes = vec![];
    ureq::get(url).timeout(Duration::from_secs(15)).call().ok()?.into_reader().take(15_000_000).read_to_end(&mut bytes).ok()?;
    let reader = ImageReader::new(Cursor::new(&bytes)).with_guessed_format().ok()?;
    let (w, _) = reader.into_dimensions().ok()?;
    let out = if w <= KEEP_UNDER {
        bytes // 이미 작으면 그대로
    } else {
        let img = image::load_from_memory(&bytes).ok()?.resize(TARGET_W, u32::MAX, FilterType::Triangle);
        let mut jpg = vec![];
        img.to_rgb8().write_with_encoder(JpegEncoder::new_with_quality(&mut jpg, 82)).ok()?;
        jpg
    };
    let _ = fs::create_dir_all(cache);
    let _ = fs::write(&path, &out);
    let m = mime(&out);
    Some((out, m))
}

fn mime(bytes: &[u8]) -> String {
    match image::guess_format(bytes) {
        Ok(image::ImageFormat::Png) => "image/png",
        Ok(image::ImageFormat::WebP) => "image/webp",
        Ok(image::ImageFormat::Gif) => "image/gif",
        _ => "image/jpeg",
    }
    .into()
}

/// 일주일 넘은 캐시 파일을 지운다 (켤 때 한 번)
pub fn prune(cache: &Path) {
    let limit = Duration::from_secs(CACHE_DAYS * 24 * 3600);
    for e in fs::read_dir(cache).into_iter().flatten().flatten() {
        let old = e.metadata().and_then(|m| m.modified()).ok().and_then(|t| SystemTime::now().duration_since(t).ok()).is_some_and(|age| age > limit);
        if old {
            let _ = fs::remove_file(e.path());
        }
    }
}

/// `?u=<인코딩된 주소>` 에서 주소를 꺼낸다
pub fn url_of(query: &str) -> Option<String> {
    let raw = query.split('&').find_map(|kv| kv.strip_prefix("u="))?;
    let mut out = vec![];
    let b = raw.as_bytes();
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'%' => {
                let hex = std::str::from_utf8(b.get(i + 1..i + 3)?).ok()?;
                out.push(u8::from_str_radix(hex, 16).ok()?);
                i += 3;
            }
            b'+' => { out.push(b' '); i += 1 }
            c => { out.push(c); i += 1 }
        }
    }
    String::from_utf8(out).ok()
}
