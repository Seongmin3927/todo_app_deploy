# Render 배포: "No open ports detected on 0.0.0.0"

- 날짜: 2026-12-16
- 환경: Render 무료 Web Service, 저장소 `Seongmin3927/todo_app_deploy`, 커밋 `d66d77d`, Node 26.15.0
- 상태: 코드 수정 완료(이 기록과 같은 커밋). Render 환경변수 정리는 사용자가 할 일

## 증상

빌드는 성공했지만 배포 단계에서 1분마다 아래 메시지가 반복되고 서비스가 열리지 않았다.

```
==> Running 'npm run start'
> node --env-file-if-exists=.env server/index.js
.env not found. Continuing without it.
Todo 앱 실행 중: 127.0.0.1:3000 (http://localhost:3000)
Supabase: https://<프로젝트>.supabase.co (로그인한 사용자 토큰으로 호출, RLS 적용)
배포 모드: 프록시 뒤(HTTPS), 로그인 쿠키 Secure
==> No open ports detected on 0.0.0.0, continuing to scan...
==> Docs on specifying a port: https://render.com/docs/web-services#port-binding
```

## 원인

1. 로그의 `.env not found` → `.env` 파일은 없다(정상, git에 올라가지 않음).
2. 그런데도 서버가 `127.0.0.1:3000` 에서 시작했다.
   - 코드의 기본값은 `HOST` 가 없으면 `0.0.0.0` 이다.
   - Render 는 보통 `PORT=10000` 을 넣어 준다.
   - 따라서 **Render 서비스의 환경변수에 `HOST=127.0.0.1`, `PORT=3000` 이 들어 있었다**. 내 컴퓨터용 `.env` 를 통째로 붙여 넣은 것으로 보인다.
3. `127.0.0.1` 은 "같은 컴퓨터 안에서 온 요청만 받기"라서, Render 의 포트 검사기와 프록시가 서버에 닿을 수 없다. 그래서 열린 포트가 없다고 나온다.
4. 코드 쪽 약점: 배포 모드(`RENDER=true`)인데도 루프백 주소 `HOST` 를 그대로 따랐다.

## 재현 (내 컴퓨터)

Render 와 같은 조건으로 실행했다: `.env` 파일 없이 `RENDER=true`, `HOST=127.0.0.1`, `PORT` 지정.
그다음 루프백이 아닌 주소(이 컴퓨터의 LAN IP)로 `/healthz` 에 접속해 봤다.

| | 서버 로그 | 실제로 받는 주소 | 바깥 주소로 접속 |
| --- | --- | --- | --- |
| 수정 전 (`d66d77d`) | `Todo 앱 실행 중: 127.0.0.1:10004` | `127.0.0.1` | 거부됨 (ECONNREFUSED) — Render 로그와 같은 증상 |
| 수정 후 | 경고 출력 후 `Todo 앱 실행 중: 0.0.0.0:10005` | `0.0.0.0` | HTTP 200 |

## 수정

`server/index.js` 의 `pickHost()`:

- `HOST` 가 없으면 `0.0.0.0` (이전과 같음)
- 배포 모드(`RENDER=true` 또는 `TRUST_PROXY=1`)에서 `HOST` 가 `127.*`, `localhost`, `::1` 이면 **무시하고 `0.0.0.0`** 으로 받는다. 이때 로그에 경고를 남긴다.
  ```
  경고: 배포 환경에서 HOST=127.0.0.1 는 바깥에서 접속할 수 없어 무시하고 0.0.0.0 에서 받습니다. 배포 서비스의 환경변수에서 HOST(와 PORT)를 지우세요.
  ```
- 내 컴퓨터(배포 모드 아님)에서는 `.env` 의 `HOST=127.0.0.1` 을 그대로 따른다. 내 컴퓨터에서만 접속되는 것도 이전과 같다.

`PORT=3000` 은 `0.0.0.0` 에서 받기만 하면 Render 가 그 포트를 찾아 연결하므로 동작한다. 그래도 Render 가 정해 주는 값을 쓰는 것이 기본이다.

## 확인

- 위 재현 표: 수정 후 `0.0.0.0` 에서 받고, 바깥 주소로 접속하면 200
- 배포 조건 점검 9/9 통과
  - `PORT` 로 시작하고 `0.0.0.0` 에서 받음
  - 화면 파일 제공, `/.env` 는 404
  - 로그인 전 401, 다른 사이트 요청 403
  - 틀린 비밀번호는 Supabase 가 거부
- 내 컴퓨터 모드(`npm start`, `.env` 사용): 여전히 `127.0.0.1:3000` 에서만 받음

## 사용자가 할 일 (Render 대시보드)

1. 서비스 → **Environment** 에서 `HOST`, `PORT` 를 지운다. `DATABASE_URL`, `DB_PATH` 가 있다면 그것도 지운다(앱 서버는 쓰지 않음).
2. 남길 것은 `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SESSION_SECRET` 3개다.
3. 수정 커밋을 push 한 뒤 다시 배포한다.
4. 로그에서 두 가지를 확인한다.
   - `Todo 앱 실행 중: 0.0.0.0:<포트>`
   - `Your service is live`
   - 경고 줄이 보이면 1번이 아직 안 된 것이다.

## 다시 생기지 않게

- README 배포 절차: 환경변수는 3개만 넣고, `HOST`·`PORT` 는 넣지 않는다고 적어 두었다(⚠️ 표시).
- 코드: 같은 실수를 해도 배포 모드에서는 `0.0.0.0` 으로 받고 경고를 남긴다.
- 참고: Render 의 빌드 명령은 `npm install` 로 되어 있었다. 동작에는 문제가 없지만, README 대로 `npm ci` 로 하면 `package-lock.json` 과 똑같은 버전을 설치한다.
