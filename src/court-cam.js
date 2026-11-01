// Court 테마의 카메라. 바탕화면(court.js)과 위젯의 라인 글씨(court-lines.js)가 같이 써서, 글씨가 코트와 같은 원근으로 바닥에 놓인다.
// 세상 좌표: x 동쪽, y 북쪽, z 위 (미터). 원점 = 코트 가운데. 카메라는 남쪽 하늘에서 조금(tilt) 기울여 내려다본다 (직교 투영 = 망원 렌즈).
// 그린 뒤 화면 아래(가까운 쪽)를 persp 만큼 넓혀 사다리꼴 원근을 흉내 낸다 (court.js 의 keystone, 아래 warp 가 그 식)
const COURT_CAM = { tilt: 5, persp: 0.17, margin: 0.63 };   // court-tune.html 조절판은 court.js 의 CT 로 같은 이름을 바꿔 본다

function courtCamera(W, H, cam = COURT_CAM) {
  const TILT = cam.tilt * Math.PI / 180, PERSP = Math.max(cam.persp, .001);
  // 코트(초록 면)를 화면 가운데에, 둘레에 코트 짧은 쪽 너비의 2/3 만큼 여백. 원근(keystone)이 가운데 줄을 kc 배 키우므로 그만큼 덜어서 맞춘다
  const kc = Math.sqrt(1 + PERSP), cyFrac = (kc - 1) / PERSP;       // 원근을 거친 뒤 화면 가운데에 오는 원본 줄 (위에서부터 비율)
  const gw = 23.77 + 2.4, gh = 10.97 + 2.4, margin = gh * cam.margin;
  const S = Math.min(H / ((gh + 2 * margin) * Math.cos(TILT) * kc), W / ((gw + 2 * margin) * kc));
  const CX = W / 2, CY = H * cyFrac;
  return {
    W, H, S, CX, CY, TILT, PERSP,
    P: (x, y, z = 0) => [CX + S * x, CY - S * (y * Math.cos(TILT) + z * Math.sin(TILT))],     // 세상 → 원근 전 화면
    warp: ([x, y]) => { const k = 1 + PERSP * y / H; return [W / 2 + (x - W / 2) * k, y + PERSP * y * y / (2 * H)]; },   // 원근 전 → 화면
  };
}
