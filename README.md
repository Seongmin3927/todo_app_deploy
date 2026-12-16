# Todo 앱

할 일 앱입니다. 서버는 내 컴퓨터에서 돌고, 로그인과 데이터는 **Supabase(무료 플랜)** 를 씁니다.

- 로그인: **Supabase Auth** (이메일 + 비밀번호)
- 데이터: Supabase PostgreSQL, **RLS(행 수준 보안)** 로 "자기 할 일만" 보이고 바뀌게
- 백엔드: Node.js + Express. Supabase 를 부르는 건 백엔드뿐이고, **로그인한 사용자의 토큰으로** 부릅니다
- 화면: 순수 HTML/CSS/JS (`public/`). 백엔드 `/api/*` 에만 요청하고, Supabase 주소·키·토큰을 모릅니다

만들 기능과 조건은 [PRD.md](PRD.md)에 있습니다. 처음에는 내 컴퓨터의 SQLite 파일(`todo.db`)에 저장하는 앱으로 만들었고, 그 버전은 [legacy-sqlite/](legacy-sqlite/)에 남겨 두었습니다. 지금 버전은 Supabase로 전환한 앱입니다.

## 작동 화면

### 1) 로컬 DB(SQLite) 버전 — `legacy-sqlite/`

| 추가하고 완료 표시 | 서버를 껐다 켠 뒤에도 남음 | 삭제 |
| --- | --- | --- |
| ![로컬: 할 일 3개 추가, "장 보기" 완료 표시](screenshots/local-1-add-and-done.jpg) | ![로컬: 서버 재시작 후 그대로](screenshots/local-2-after-restart.jpg) | ![로컬: "장 보기" 삭제 후](screenshots/local-3-after-delete.jpg) |

### 2) Supabase 버전 — 지금 앱

| 추가하고 완료 표시 | 서버를 껐다 켠 뒤에도 남음 | 삭제 |
| --- | --- | --- |
| ![Supabase: 할 일 추가, 완료 표시](screenshots/supabase-1-add-and-done.jpg) | ![Supabase: 서버 재시작 후 그대로](screenshots/supabase-2-after-restart.jpg) | ![Supabase: 삭제 후](screenshots/supabase-3-after-delete.jpg) |

## 확인 기록

<!-- 과제 안내에 따라 직접 확인한 결과를 한 줄씩 적습니다. -->

- 로컬(SQLite) 저장: 추가한 일과 삭제한 일 모두 그대로였다.
- 클라우드(Supabase) 전환: 서버를 Supabase(Postgres + Supabase Auth)로 바꾼 뒤 할 일을 추가·완료·삭제하고 서버를 껐다 켜도 데이터가 남았고, 대시보드 Table Editor의 `todos` 표에 행이 쌓였다.
- RLS 확인: `todos` 표에 RLS가 켜져 있고 조회·추가·수정·삭제 정책 4개가 있으며, 계정 B는 계정 A의 할 일을 볼 수 없고 수정·삭제를 시도해도 빈 결과만 돌아와 A의 할 일이 그대로였다.

## 구조

```
브라우저(화면) ──/api/*──▶ 백엔드(Express) ──사용자 토큰 + publishable 키──▶ Supabase
                 쿠키(HttpOnly)               (auth.uid() = 그 사용자 → RLS 적용)
```

- 로그인하면 Supabase Auth 가 준 access/refresh 토큰을 **서명된 HttpOnly 쿠키**에 넣습니다. 화면 JS 는 읽을 수 없습니다.
- 백엔드는 요청마다 그 토큰으로 Supabase 클라이언트를 만들어 호출합니다. DB 에서는 `auth.uid()` 가 그 사용자가 되고, RLS 정책이 본인 행만 허용합니다.
- access token 이 곧 만료되면 refresh token 으로 새로 받습니다.
- **secret(service_role) 키는 쓰지 않습니다.** `.env` 에 넣으면 서버가 켜지지 않습니다.

## 처음 설정

필요한 것: Node.js 22.13 이상, Supabase 프로젝트 (둘 다 무료)

1. `npm install`
2. `.env.example` 을 복사해 `.env` 를 만들고 채웁니다.
   - `SUPABASE_URL`: `https://<프로젝트ID>.supabase.co`
   - `SUPABASE_PUBLISHABLE_KEY`: 대시보드 → **Project Settings → API Keys** 의 publishable 키(`sb_publishable_…`)
   - `SESSION_SECRET`: `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`
   - `DATABASE_URL`: 대시보드 → **Connect → Session pooler** (표를 만드는 설치 스크립트에서만 씀)
3. 표·RLS 정책·함수 만들기 (처음 한 번):
   ```powershell
   npm run db:setup
   ```
4. `npm start` → http://localhost:3000 → 회원가입

### Supabase Auth 설정 (대시보드 → Authentication)

- **이메일 인증: 끔.** 이 프로젝트는 **Sign In / Providers → Email → Confirm email** 을 꺼 두었습니다. 가입하면 확인 메일 없이 바로 로그인됩니다(API는 201).
  - 이유: 내 컴퓨터에서 혼자 쓰는 앱이고, 무료 플랜의 기본 메일 발송은 시간당 몇 통으로 제한되기 때문입니다.
  - 알아 둘 점: 이메일 주소의 주인인지 확인하지 않으므로, 남의 이메일로도 가입할 수 있습니다. 여러 사람이 쓰게 되면 다시 켜세요. 켜면 가입 후 인증 메일의 링크를 눌러야 로그인되고, API는 202(인증 메일 안내)를 돌려줍니다.
- 이메일 인증을 다시 켠다면 **URL Configuration → Site URL** 이 `http://localhost:3000` 인지 확인하세요. 인증 메일의 링크가 이 주소로 돌아옵니다.

## 배포 (Render 무료 Web Service 1개)

화면과 백엔드가 한 서비스에서 돕니다. 백엔드(Express)가 `public/` 화면 파일도 함께 보내고, 화면은 같은 주소의 `/api/*` 만 부릅니다.

1. Render → **New → Web Service** → 이 GitHub 저장소 선택, Instance Type **Free**
2. 설정
   - **Language**: Node
   - **Build Command**: `npm ci`
   - **Start Command**: `npm start`
   - **Health Check Path**(선택): `/healthz`
3. **Environment Variables** (값은 내 `.env` 에서 복사)
   - `SUPABASE_URL`
   - `SUPABASE_PUBLISHABLE_KEY`
   - `SESSION_SECRET`
4. 넣지 않는 것
   - `PORT`, `HOST`: Render 가 `PORT` 를 정해 주고, `HOST` 가 없으면 `0.0.0.0` 에서 받습니다.
     ⚠️ 내 `.env` 의 `HOST` 값은 `127.0.0.1`(localhost)입니다. Render 에 넣으면 바깥에서 접속할 수 없습니다.
   - `DATABASE_URL`: 표를 만드는 스크립트 전용 관리자 접속입니다. 앱 서버는 쓰지 않으므로 서버에 두지 않습니다.
   - `DB_PATH`: 예전 SQLite 버전용이라 지금 앱은 쓰지 않습니다.

배포 모드에서 달라지는 것: Render 는 `RENDER=true` 를 자동으로 넣어 줍니다. 이때 서버는 Render 의 HTTPS 프록시 1단을 믿고(`trust proxy`), 로그인 쿠키에 `Secure` 를 붙입니다. 로그인 시도 제한도 실제 방문자 IP 기준으로 셉니다. Render 가 아닌 곳에 배포한다면 `TRUST_PROXY=1` 을 넣으세요.

⚠️ localhost 값 — 배포 뒤 할 일: 환경변수는 아니지만 Supabase 대시보드 → **Authentication → URL Configuration → Site URL** 을 `https://<서비스이름>.onrender.com` 으로 바꿉니다. 지금은 이메일 인증을 꺼 두어 인증 메일을 보내지 않지만, 다시 켜면 메일의 링크가 이 주소로 돌아옵니다.

무료 플랜은 15분 동안 요청이 없으면 잠들고, 다음 요청 때 깨어나느라 첫 화면이 수십 초 걸릴 수 있습니다.

## RLS 정책 (supabase/migrations/001_todos_rls.sql)

| 표 | 내용 | 정책 |
| --- | --- | --- |
| `todos` | 할 일. `user_id` = 주인(기본값 `auth.uid()`) | 조회·추가·수정·삭제 모두 `auth.uid() = user_id` |
| `tags` | 태그. 사용자마다 이름 하나씩 | 같음 |
| `todo_tags` | 할 일 ↔ 태그 연결 | 조회·삭제는 본인 것, 추가는 **내 할 일 + 내 태그** 일 때만 |

- 로그인 안 한 요청(`anon`)은 표·함수에 아무 권한이 없습니다.
- 주인(`user_id`)을 남으로 바꾸거나, 남의 이름으로 추가하는 것도 막힙니다.
- 목록·추가·수정은 DB 함수(`list_todos`, `create_todo`, `update_todo`, `list_tags`)로 한 번에 처리합니다. 함수는 **security invoker**(호출한 사용자 권한)라 RLS 가 그대로 적용됩니다.
- `updated_at`, `completed_at` 은 DB 트리거가 기록합니다.

## 예전 데이터 옮기기 (아이디 로그인 시절 → Supabase Auth 계정)

먼저 앱에서 새로 회원가입한 뒤:

```powershell
npm run db:import-legacy -- <예전 아이디> <가입한 이메일>
```

예전 데이터(`todo_app` 스키마)는 관리자 접속으로 읽기만 하고, 새 표에 쓰는 건 **그 사용자 권한으로** 해서 RLS 를 통과합니다.
다 옮긴 뒤 예전 데이터가 필요 없으면 Supabase SQL Editor 에서 `drop schema todo_app cascade;` 로 지울 수 있습니다.

## 설정 (.env)

| 이름 | 쓰는 곳 | 설명 |
| --- | --- | --- |
| `PORT`, `HOST` | 서버 | 내 컴퓨터: `3000`, `127.0.0.1`(내 컴퓨터에서만 접속). 비우면 `0.0.0.0`. 배포에는 넣지 않음 |
| `SUPABASE_URL` | 서버 | 프로젝트 주소 |
| `SUPABASE_PUBLISHABLE_KEY` | 서버 | publishable(anon) 키. 혼자서는 데이터를 못 읽음 |
| `SESSION_SECRET` | 서버 | 로그인 쿠키 서명 키, 32자 이상 — **비밀값** |
| `DATABASE_URL` | 설치·이전 스크립트 | DB 관리자 접속 — **비밀값**. 앱 서버는 쓰지 않음 |

## 폴더 구조

```
server/
  index.js      API 라우트 + 화면 파일 제공
  auth.js       Supabase Auth 가입·로그인·로그아웃, 토큰 쿠키·갱신
  supabase.js   Supabase 클라이언트 (publishable 키 + 사용자 토큰)
  todos.js      입력 확인 + DB 함수 호출
supabase/migrations/
  001_todos_rls.sql   표, 권한, RLS 정책, 함수
scripts/
  db-setup.js         migrations 적용 (npm run db:setup)
  import-legacy.js    예전 아이디 계정 데이터 → Supabase Auth 계정
public/
  index.html, style.css, app.js   화면
```

## 기능

- 이메일 회원가입·로그인·로그아웃 (가입·로그인 시도는 15분에 20번까지)
- 할 일 추가 / 목록 / 수정 / 완료 표시 / 삭제
- 시작일·마감일 (둘 다 선택, 시작일 > 마감일은 거부)
- 태그 (쉼표로 여러 개, 태그를 누르면 그 태그만 보기)
- **오늘 할 일** (`#/today`): 시작했거나(시작일 ≤ 오늘), 시작일 없이 마감일이 오늘 이전인 안 끝난 일 + 오늘 완료한 일
- 검색: 제목·메모·태그 이름 (대소문자 구분 없음)

## API

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| POST | `/api/auth/signup` | 가입 `{ email, password }` → 바로 로그인(201) 또는 인증 메일 안내(202) |
| POST | `/api/auth/login` | 로그인 `{ email, password }` |
| POST | `/api/auth/logout` | 로그아웃 (Supabase 세션도 끊음) |
| GET | `/api/auth/me` | 지금 로그인한 사용자 (안 했으면 401) |
| GET | `/api/todos?view=all\|today&status=all\|active\|done&q=&tag=` | 목록 |
| GET | `/api/todos/:id` | 하나 보기 |
| POST | `/api/todos` | 추가 `{ title, memo?, start_date?, due_date?, tags?: [] }` |
| PATCH | `/api/todos/:id` | 수정·완료 `{ is_done?, title?, memo?, start_date?, due_date?, tags? }` |
| DELETE | `/api/todos/:id` | 삭제 |
| GET | `/api/tags` | 태그 목록 (할 일이 붙은 태그만, 개수 포함) |

## 문제 해결

- **서버가 켜지지 않고 SUPABASE_… 를 넣으라고 나옴** → `.env` 에 `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` 확인
- **secret 키가 들어 있다고 나옴** → publishable 키로 바꾸기
- **가입했는데 "이메일 인증이 필요" 안내가 나옴** → Confirm email 이 다시 켜져 있습니다. 메일의 링크를 누르거나, 대시보드에서 끄기
- **인증 메일을 너무 자주 보냈다고 나옴** → Confirm email 이 켜져 있을 때의 무료 플랜 발송 제한. 잠시 기다리거나 Confirm email 끄기
- **Supabase 와 통신하지 못했습니다** → 프로젝트가 일시정지(Paused)인지 대시보드에서 확인 (무료 플랜은 약 1주 안 쓰면 일시정지)
- **포트를 이미 쓰고 있습니다** → 예전에 켠 서버를 Ctrl+C 로 끄고 다시 실행

`.env`, `*.db`(및 보조 파일), `node_modules/` 는 `.gitignore` 에 들어 있어 git에 올라가지 않습니다.
