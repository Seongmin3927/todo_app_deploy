// 로그인: Supabase Auth (이메일 + 비밀번호). 비밀번호 확인·저장은 Supabase 가 합니다.
//  - 로그인하면 Supabase 가 준 access/refresh 토큰을 서명된 HttpOnly 쿠키(cookie-session)에 보관합니다.
//    화면(JS)은 토큰을 볼 수 없고, 백엔드만 이 토큰으로 Supabase 를 호출합니다.
//  - access token 이 곧 만료되면 refresh token 으로 새로 받습니다.
//  - express-rate-limit 로 가입·로그인 시도 횟수를 제한합니다.
import express from 'express';
import cookieSession from 'cookie-session';
import { rateLimit } from 'express-rate-limit';
import { authClient, userClient, decodeJwt, supabaseUrl } from './supabase.js';

const SESSION_DAYS = 30;
const REFRESH_MARGIN_MS = 60_000; // 만료 1분 전이면 미리 갱신

// ---------- 세션 쿠키 ----------

export function sessionMiddleware() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    console.error(
      'SESSION_SECRET 이 .env 에 없거나 너무 짧습니다(32자 이상).\n' +
        '만드는 법: node -e "console.log(require(\'node:crypto\').randomBytes(32).toString(\'hex\'))"'
    );
    process.exit(1);
  }
  return cookieSession({
    name: 'todo_session',
    keys: [secret],
    httpOnly: true,
    sameSite: 'strict',
    // 배포(HTTPS)에서는 Secure 쿠키, 내 컴퓨터(http://localhost)에서는 끔
    secure: isBehindProxy(),
    maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
  });
}

// Render 는 RENDER=true 를 자동으로 넣어 줍니다. 다른 곳에 배포하면 TRUST_PROXY=1 을 넣으세요.
export function isBehindProxy() {
  return process.env.RENDER === 'true' || process.env.TRUST_PROXY === '1';
}

function saveSession(req, session) {
  req.session = { at: session.access_token, rt: session.refresh_token };
}

// ---------- 미들웨어 ----------

// 쿠키의 토큰으로 req.user 와 req.supabase(이 사용자 권한의 클라이언트)를 준비합니다.
export async function loadUser(req, res, next) {
  const at = req.session?.at;
  const rt = req.session?.rt;
  if (typeof at !== 'string' || typeof rt !== 'string') return next();

  let token = at;
  let claims = decodeJwt(at);
  if (!claims?.exp || claims.exp * 1000 - Date.now() < REFRESH_MARGIN_MS) {
    const { data, error } = await authClient().auth.refreshSession({ refresh_token: rt });
    if (error || !data.session) {
      req.session = null; // 갱신 실패(로그아웃됨·만료) → 다시 로그인
      return next();
    }
    saveSession(req, data.session);
    token = data.session.access_token;
    claims = decodeJwt(token);
  }
  if (!claims?.sub || claims.role !== 'authenticated') {
    req.session = null;
    return next();
  }
  req.user = { id: claims.sub, email: claims.email };
  req.accessToken = token;
  req.supabase = userClient(token);
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: '로그인이 필요합니다.' });
  next();
}

// ---------- 입력 확인 ----------

function readCredentials(body) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return { error: '이메일 주소를 확인해 주세요.' };
  if (password.length < 8) return { error: '비밀번호는 8자 이상이어야 합니다.' };
  if (password.length > 72) return { error: '비밀번호는 72자 이하로 입력해 주세요.' };
  return { email, password };
}

// Supabase Auth 오류 → 알아보기 쉬운 안내
function authError(res, error) {
  const code = error?.code;
  const map = {
    invalid_credentials: [401, '이메일 또는 비밀번호가 맞지 않습니다.'],
    email_not_confirmed: [403, '이메일 인증이 아직 안 됐습니다. 메일함의 확인 링크를 누른 뒤 로그인해 주세요.'],
    user_already_exists: [400, '이미 가입된 이메일입니다. 로그인해 주세요.'],
    email_exists: [400, '이미 가입된 이메일입니다. 로그인해 주세요.'],
    weak_password: [400, '비밀번호가 너무 쉽습니다. 더 길거나 복잡하게 정해 주세요.'],
    signup_disabled: [403, '지금은 회원가입이 꺼져 있습니다(Supabase 설정).'],
    email_address_invalid: [400, '사용할 수 없는 이메일 주소입니다.'],
    over_email_send_rate_limit: [429, '인증 메일을 너무 자주 보냈습니다. 잠시 뒤 다시 해 주세요.'],
    over_request_rate_limit: [429, '요청이 너무 많습니다. 잠시 뒤 다시 해 주세요.'],
  };
  const [status, message] = map[code] ?? [error?.status >= 500 || !error?.status ? 503 : 400, '로그인 서버(Supabase)와 통신하지 못했습니다.'];
  if (!map[code]) console.error('Supabase Auth 오류:', code, error?.message);
  return res.status(status).json({ error: message });
}

// ---------- 라우트: /api/auth/* ----------

export const authRouter = express.Router();

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: '시도가 너무 많습니다. 15분 뒤에 다시 해 주세요.' },
});

authRouter.get('/me', (req, res) => {
  if (!req.user) return res.status(401).json({ error: '로그인이 필요합니다.' });
  res.json({ user: req.user });
});

authRouter.post('/signup', limiter, async (req, res) => {
  const input = readCredentials(req.body);
  if (input.error) return res.status(400).json({ error: input.error });

  const { data, error } = await authClient().auth.signUp({ email: input.email, password: input.password });
  if (error) return authError(res, error);

  if (data.session) {
    // 이메일 인증을 끈 프로젝트: 바로 로그인
    saveSession(req, data.session);
    return res.status(201).json({ user: { id: data.user.id, email: data.user.email } });
  }
  // 이메일 인증이 켜진 프로젝트: 메일의 링크를 눌러야 로그인 가능
  // (이미 가입된 이메일이어도 Supabase 는 같은 응답을 줍니다 — 가입 여부를 남에게 알려 주지 않기 위해)
  res.status(202).json({
    needsConfirmation: true,
    message: `${input.email} 로 인증 메일을 보냈습니다. 메일의 링크를 누른 뒤 로그인해 주세요. (이미 가입한 이메일이면 바로 로그인하세요)`,
  });
});

authRouter.post('/login', limiter, async (req, res) => {
  const input = readCredentials(req.body);
  if (input.error) return res.status(401).json({ error: '이메일 또는 비밀번호가 맞지 않습니다.' });

  const { data, error } = await authClient().auth.signInWithPassword({ email: input.email, password: input.password });
  if (error) return authError(res, error);
  saveSession(req, data.session);
  res.json({ user: { id: data.user.id, email: data.user.email } });
});

authRouter.post('/logout', async (req, res) => {
  // Supabase 쪽 세션(refresh token)도 끊어서, 쿠키가 새어 나가도 더 갱신되지 않게 합니다.
  if (req.accessToken) {
    // Supabase Auth 의 로그아웃 API (본인 토큰으로 본인 세션만 끊음)
    await fetch(`${supabaseUrl}/auth/v1/logout?scope=local`, {
      method: 'POST',
      headers: { apikey: process.env.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${req.accessToken}` },
    }).catch(() => {});
  }
  req.session = null;
  res.status(204).end();
});
