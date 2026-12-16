// 백엔드 서버: /api/* 로 JSON API를 제공하고, public/ 폴더의 화면 파일을 내려줍니다.
// DB(Supabase)는 이 서버만 호출하며, 항상 로그인한 사용자의 토큰으로 호출합니다(RLS 적용).
import express from 'express';
import { fileURLToPath } from 'node:url';
import { supabaseUrl } from './supabase.js';
import { sessionMiddleware, loadUser, requireAuth, authRouter, isBehindProxy } from './auth.js';
import {
  ValidationError,
  UpstreamError,
  listTodos,
  getTodo,
  createTodo,
  updateTodo,
  deleteTodo,
  listTags,
  localToday,
} from './todos.js';

// 배포(Render 등)에서는 플랫폼이 정한 PORT 로, 모든 주소(0.0.0.0)에서 받습니다.
// 내 컴퓨터에서는 .env 에 HOST=127.0.0.1 을 넣어 내 컴퓨터에서만 접속되게 합니다.
const PORT = Number(process.env.PORT) || 3000;
const BEHIND_PROXY = isBehindProxy();
const HOST = pickHost();

// 배포(프록시 뒤)에서 HOST 가 127.0.0.1·localhost 이면 바깥(프록시)에서 접속할 수 없어 서비스가 뜨지 않습니다.
// 내 컴퓨터용 .env 값을 배포 환경변수에 그대로 넣는 실수가 흔해서, 이때는 무시하고 0.0.0.0 으로 받습니다.
// (docs/debugging/2026-12-16-render-no-open-ports.md)
function pickHost() {
  const host = process.env.HOST?.trim();
  if (!host) return '0.0.0.0';
  if (BEHIND_PROXY && /^(127\.|localhost$|::1$)/i.test(host)) {
    console.warn(
      `경고: 배포 환경에서 HOST=${host} 는 바깥에서 접속할 수 없어 무시하고 0.0.0.0 에서 받습니다. ` +
        '배포 서비스의 환경변수에서 HOST(와 PORT)를 지우세요.'
    );
    return '0.0.0.0';
  }
  return host;
}

const app = express();
app.disable('x-powered-by');
// Render 는 HTTPS 를 앞단 프록시에서 받고, 이 서버에는 http 로 넘깁니다.
// 프록시 1단을 믿어야 req.protocol(https)과 req.ip(실제 방문자 IP)가 맞게 나옵니다.
if (BEHIND_PROXY) app.set('trust proxy', 1);

app.get('/healthz', (req, res) => res.json({ ok: true }));
app.use(express.json({ limit: '50kb' }));
app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));

// 다른 사이트에서 보낸 요청은 막습니다 (쿠키 SameSite=strict 에 더한 이중 안전장치).
app.use('/api', (req, res, next) => {
  const origin = req.get('origin');
  if (req.method !== 'GET' && origin) {
    let sameHost = false;
    try {
      const host = new URL(origin).host;
      // 프록시 뒤에서는 공개 주소가 X-Forwarded-Host 로 올 수도 있습니다.
      sameHost = host === req.get('host') || (BEHIND_PROXY && host === req.get('x-forwarded-host'));
    } catch {}
    if (!sameHost) return res.status(403).json({ error: '허용되지 않은 요청입니다.' });
  }
  next();
});

app.use(sessionMiddleware());
app.use(loadUser);
app.use('/api/auth', authRouter);

// 여기부터는 로그인해야 쓸 수 있는 API
app.use(['/api/todos', '/api/tags'], requireAuth);

function parseId(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: '잘못된 id 입니다.' });
    return null;
  }
  return id;
}

const notFound = (res) => res.status(404).json({ error: '할 일을 찾을 수 없습니다.' });

// 목록: GET /api/todos?view=all|today&status=all|active|done&q=검색어&tag=태그id
app.get('/api/todos', async (req, res) => {
  const view = req.query.view === 'today' ? 'today' : 'all';
  const status = ['active', 'done'].includes(req.query.status) ? req.query.status : 'all';
  const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 100) : '';
  const tag = Number(req.query.tag);
  const tagId = Number.isInteger(tag) && tag > 0 ? tag : undefined;
  res.json({ today: localToday(), todos: await listTodos(req.supabase, { view, status, q, tagId }) });
});

app.get('/api/todos/:id', async (req, res) => {
  const id = parseId(req, res);
  if (id === null) return;
  const todo = await getTodo(req.supabase, id);
  if (!todo) return notFound(res);
  res.json(todo);
});

// 추가: POST /api/todos  { title, memo?, start_date?, due_date?, tags?: [] }
app.post('/api/todos', async (req, res) => {
  res.status(201).json(await createTodo(req.supabase, req.body ?? {}));
});

// 수정(완료 표시 포함): PATCH /api/todos/:id  { is_done?, title?, memo?, start_date?, due_date?, tags? }
app.patch('/api/todos/:id', async (req, res) => {
  const id = parseId(req, res);
  if (id === null) return;
  const todo = await updateTodo(req.supabase, id, req.body ?? {});
  if (!todo) return notFound(res);
  res.json(todo);
});

// 삭제: DELETE /api/todos/:id
app.delete('/api/todos/:id', async (req, res) => {
  const id = parseId(req, res);
  if (id === null) return;
  if (!(await deleteTodo(req.supabase, id))) return notFound(res);
  res.status(204).end();
});

// 태그 목록(할 일이 1개 이상 붙은 태그만): GET /api/tags
app.get('/api/tags', async (req, res) => {
  res.json(await listTags(req.supabase));
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: '없는 API 입니다.' });
});

app.use((err, req, res, next) => {
  if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: '요청 본문이 올바른 JSON이 아닙니다.' });
  console.error(err.message || err);
  if (err instanceof UpstreamError) {
    if (/PGRST30[1-3]|JWT/i.test(err.message)) {
      req.session = null;
      return res.status(401).json({ error: '로그인이 만료되었습니다. 다시 로그인해 주세요.' });
    }
    return res.status(503).json({ error: 'Supabase 와 통신하지 못했습니다. 잠시 뒤 다시 해 주세요.' });
  }
  res.status(500).json({ error: '서버 오류가 발생했습니다.' });
});

// Express 5 는 서버를 못 켰을 때도 이 콜백을 부르므로 err 를 꼭 확인합니다.
app.listen(PORT, HOST, (err) => {
  if (err) {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `포트 ${PORT} 를 이미 다른 프로그램이 쓰고 있어 서버를 켜지 못했습니다.\n` +
          '이전에 켠 서버가 있다면 그 터미널에서 Ctrl+C 로 끈 뒤 다시 실행하세요. (또는 .env 의 PORT 를 바꾸세요)'
      );
    } else {
      console.error('서버를 켜지 못했습니다:', err);
    }
    process.exit(1);
  }
  console.log(`Todo 앱 실행 중: ${HOST}:${PORT}` + (HOST === '127.0.0.1' ? ` (http://localhost:${PORT})` : ''));
  console.log(`Supabase: ${supabaseUrl} (로그인한 사용자 토큰으로 호출, RLS 적용)`);
  if (BEHIND_PROXY) console.log('배포 모드: 프록시 뒤(HTTPS), 로그인 쿠키 Secure');
});
