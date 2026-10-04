//! 날씨(Open-Meteo)와 가구·제품 픽(디자인 매체 RSS: 이미지 + 짧은 설명).
use serde::{Deserialize, Serialize};
use std::time::Duration;

fn get(url: &str) -> Option<String> {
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
    pub place: String,
    pub temp: f64,
    pub high: f64,
    pub low: f64,
    /// WMO 날씨 코드 (0 맑음, 1~3 구름, 45·48 안개, 51~67 비, 71~77 눈, 80~82 소나기, 95~ 뇌우)
    pub code: i64,
    pub is_day: bool,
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
        place: p.name.clone(),
        temp: c["temperature_2m"].as_f64()?,
        code: c["weather_code"].as_i64()?,
        is_day: c["is_day"].as_i64() == Some(1),
        high: d["temperature_2m_max"][0].as_f64()?,
        low: d["temperature_2m_min"][0].as_f64()?,
    })
}

// --- 가구·제품 픽 ------------------------------------------------------------

#[derive(Serialize, Deserialize, Clone)]
pub struct Feed {
    pub source: String,
    pub url: String,
}

#[derive(Serialize)]
pub struct Pick {
    pub source: String,
    pub title: String,
    pub summary: String,
    pub image: String,
    pub link: String,
}

pub fn picks(feeds: &[Feed]) -> Vec<Pick> {
    feeds.iter().filter_map(pick).collect()
}

fn pick(f: &Feed) -> Option<Pick> {
    let body = get(&f.url)?;
    // 이미지가 있는 첫 기사
    body.split("<item>").skip(1).find_map(|item| {
        let item = item.split("</item>").next()?;
        let image = image_of(item)?.replace("http://", "https://");
        let title = clean(tag(item, "title")?);
        let link = clean(tag(item, "link")?);
        let summary = shorten(&strip_html(&clean(tag(item, "description").unwrap_or(""))), 110);
        Some(Pick { source: f.source.clone(), title, summary, image, link })
    })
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
        .replace("&#8211;", "–").replace("&#8212;", "—").replace("&#038;", "&").replace("&nbsp;", " ")
        .replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").replace("&amp;", "&")
        .trim().to_string()
}

fn strip_html(s: &str) -> String {
    let mut out = String::new();
    let mut in_tag = false;
    for c in s.chars() {
        match c {
            '<' => in_tag = true,
            '>' => { in_tag = false; out.push(' ') }
            _ if !in_tag => out.push(c),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn shorten(s: &str, n: usize) -> String {
    if s.chars().count() <= n { return s.to_string() }
    let cut: String = s.chars().take(n).collect();
    // 단어 중간에서 자르지 않는다
    format!("{}…", cut.rsplit_once(' ').map(|(a, _)| a).unwrap_or(&cut))
}

#[cfg(test)]
mod tests {
    // 네트워크가 필요해서 평소엔 건너뛴다: cargo test -- --ignored --nocapture
    #[test]
    #[ignore]
    fn print_picks() {
        let feeds = [super::Feed { source: "designboom".into(), url: "https://www.designboom.com/design/feed/".into() }];
        for p in super::picks(&feeds) {
            println!("{}\n{}\n{}", p.title, p.image, p.summary);
        }
    }
}
