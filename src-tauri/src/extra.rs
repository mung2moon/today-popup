//! 날씨(Open-Meteo)와 가구·제품 핀 보드(디자인 매체 RSS: 이미지 + 제목).
use serde::{Deserialize, Serialize};
use std::time::Duration;

/// 10초 안에 받은 본문. 실패하면 None (뉴스도 같이 쓴다)
pub(crate) fn get(url: &str) -> Option<String> {
    ureq::get(url).timeout(Duration::from_secs(10)).call().ok()?.into_string().ok()
}

// --- 날씨 -------------------------------------------------------------------

#[derive(Serialize, Deserialize, Clone)]
pub struct Place {
    pub name: String,
    pub lat: f64,
    pub lon: f64,
}

#[derive(Serialize)]
pub struct Weather {
    pub temp: f64,
    pub high: f64,
    pub low: f64,
    /// WMO 날씨 코드 (0 맑음, 1~3 구름, 45·48 안개, 51~67 비, 71~77 눈, 80~82 소나기, 95~ 뇌우)
    pub code: i64,
    pub is_day: bool,
}

// 설정 창에서 날씨 지역을 이름으로 찾는다 (Open-Meteo 지오코딩). 한국 지명은 '천안' 처럼 '시' 를 빼고 쓰기 쉬운데
// 그러면 엉뚱한 곳만 나와서 '천안시' 로도 찾아 합치고, 사람이 많은 곳부터 보여 준다
#[derive(Serialize)]
pub struct Found {
    pub name: String,
    /// 도·나라 (같은 이름을 구별한다)
    pub detail: String,
    pub lat: f64,
    pub lon: f64,
}

pub fn find_place(q: &str) -> Vec<Found> {
    let q = q.trim();
    if q.is_empty() {
        return vec![];
    }
    let mut names = vec![q.to_string()];
    if q.chars().any(|c| ('가'..='힣').contains(&c)) && !q.ends_with(['시', '군', '구', '도']) {
        names.push(format!("{q}시"));
    }
    let mut all: Vec<(i64, Found)> = vec![];
    for n in names {
        let url = format!("https://geocoding-api.open-meteo.com/v1/search?name={}&count=6&language=ko&format=json", crate::news::encode(&n));
        let Some(body) = get(&url) else { continue };
        let v: serde_json::Value = serde_json::from_str(&body).unwrap_or_default();
        for r in v["results"].as_array().into_iter().flatten() {
            let (Some(name), Some(lat), Some(lon)) = (r["name"].as_str(), r["latitude"].as_f64(), r["longitude"].as_f64()) else { continue };
            if all.iter().any(|(_, f)| (f.lat - lat).abs() < 0.01 && (f.lon - lon).abs() < 0.01) {
                continue;
            }
            let detail = [r["admin1"].as_str(), r["country"].as_str()].into_iter().flatten().collect::<Vec<_>>().join(", ");
            all.push((r["population"].as_i64().unwrap_or(0), Found { name: name.into(), detail, lat, lon }));
        }
    }
    all.sort_by(|a, b| b.0.cmp(&a.0));
    all.into_iter().take(6).map(|(_, f)| f).collect()
}

pub fn weather(p: &Place) -> Option<Weather> {
    let url = format!(
        "https://api.open-meteo.com/v1/forecast?latitude={}&longitude={}&current=temperature_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1",
        p.lat, p.lon
    );
    let v: serde_json::Value = serde_json::from_str(&get(&url)?).ok()?;
    let c = &v["current"];
    let d = &v["daily"];
    Some(Weather {
        temp: c["temperature_2m"].as_f64()?,
        code: c["weather_code"].as_i64()?,
        is_day: c["is_day"].as_i64() == Some(1),
        high: d["temperature_2m_max"][0].as_f64()?,
        low: d["temperature_2m_min"][0].as_f64()?,
    })
}

// --- 가구·제품 핀 보드 --------------------------------------------------------

#[derive(Serialize, Deserialize, Clone)]
pub struct Feed {
    pub source: String,
    pub url: String,
}

#[derive(Serialize)]
pub struct Pick {
    pub source: String,
    pub title: String,
    pub image: String,
    pub link: String,
}

/// 핀 보드용: 각 피드의 `page` 쪽(1부터)에서 이미지가 있는 기사를 전부 모아 피드끼리 번갈아 섞는다.
/// 세 곳 모두 워드프레스라 `?paged=N` 으로 예전 기사를 계속 받을 수 있다
pub fn pins(feeds: &[Feed], page: u32) -> Vec<Pick> {
    // 세 곳을 동시에 받는다 (차례로 받으면 3~4초)
    let lists: Vec<Vec<Pick>> = std::thread::scope(|sc| {
        let handles: Vec<_> = feeds
            .iter()
            .map(|f| {
                sc.spawn(move || {
                    let url = if page <= 1 { f.url.clone() } else { format!("{}{}paged={page}", f.url, if f.url.contains('?') { '&' } else { '?' }) };
                    get(&url).map(|b| items_of(&b, &f.source)).unwrap_or_default()
                })
            })
            .collect();
        handles.into_iter().map(|h| h.join().unwrap_or_default()).collect()
    });
    let longest = lists.iter().map(Vec::len).max().unwrap_or(0);
    let mut iters: Vec<_> = lists.into_iter().map(Vec::into_iter).collect();
    let mut out = vec![];
    for _ in 0..longest {
        out.extend(iters.iter_mut().filter_map(Iterator::next));
    }
    out
}

fn items_of(body: &str, source: &str) -> Vec<Pick> {
    body.split("<item>")
        .skip(1)
        .filter_map(|item| {
            let item = item.split("</item>").next()?;
            let image = image_of(item)?.replace("http://", "https://");
            let title = clean(tag(item, "title")?);
            let link = clean(tag(item, "link")?);
            Some(Pick { source: source.to_string(), title, image, link })
        })
        .collect()
}

fn tag<'a>(s: &'a str, name: &str) -> Option<&'a str> {
    let open = format!("<{name}>");
    let start = s.find(&open)? + open.len();
    let end = s[start..].find(&format!("</{name}>"))? + start;
    Some(&s[start..end])
}

fn image_of(item: &str) -> Option<String> {
    // media:content / enclosure / media:thumbnail 의 url, 없으면 본문 첫 <img>
    for key in ["<media:content", "<enclosure", "<media:thumbnail"] {
        if let Some(i) = item.find(key) {
            if let Some(u) = attr(&item[i..], "url=\"") {
                return Some(u);
            }
        }
    }
    let html = clean(item);
    let i = html.find("<img")?;
    attr(&html[i..], "src=\"")
}

fn attr(s: &str, key: &str) -> Option<String> {
    let start = s.find(key)? + key.len();
    let end = s[start..].find('"')? + start;
    Some(s[start..end].to_string())
}

fn clean(s: &str) -> String {
    s.replace("<![CDATA[", "").replace("]]>", "")
        .replace("&#8217;", "’").replace("&#8216;", "‘").replace("&#8220;", "“").replace("&#8221;", "”")
        .replace("&#039;", "'").replace("&#8230;", "…").replace("&#8211;", "–").replace("&#8212;", "—").replace("&#038;", "&").replace("&nbsp;", " ")
        .replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").replace("&amp;", "&")
        .trim().to_string()
}

#[cfg(test)]
mod pin_tests {
    // 네트워크 필요: cargo test pin_pages -- --ignored --nocapture
    #[test]
    #[ignore]
    fn pin_pages() {
        let feeds = crate::data::Config::default().picks;
        for page in [1, 2] {
            let p = super::pins(&feeds, page);
            println!("page {page}: {} pins, first = {} / {}", p.len(), p[0].source, p[0].title);
        }
    }
}
