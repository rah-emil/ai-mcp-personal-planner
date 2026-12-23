import type { ConsentDescription } from '@cloudflare/workers-oauth-provider';

const TEXTS = {
  en: {
    title: (name: string) => `Allow ${name} to use your planner?`,
    unverified: 'An app chooses its name itself. Check the address above: is it the app you are connecting?',
    rights: 'It will be able to read, add and change tasks, but not delete them.',
    redirect: (host: string) => `Access will be sent to ${host}.`,
    local: 'This sends access to an app on your computer. Continue only if you have just started the sign-in there.',
    key: 'Agent key',
    keyHint: 'The AGENT_TOKEN of your server. The app does not get to see it.',
    wrongKey: 'This key does not match. Try again.',
    allow: 'Allow',
    deny: 'Cancel',
    errorTitle: 'Could not sign in',
    error: 'The request is wrong or has expired. Go back to the app and connect the planner again.',
  },
  ru: {
    title: (name: string) => `Разрешить ${name} доступ к планеру?`,
    unverified: 'Название приложение выбирает само. Проверьте адрес выше: это то приложение, которое вы подключаете?',
    rights: 'Приложение сможет читать, добавлять и менять задачи, но не удалять их.',
    redirect: (host: string) => `Доступ получит ${host}.`,
    local: 'Доступ получит программа на вашем компьютере. Продолжайте, только если вы сами сейчас начали вход в ней.',
    key: 'Ключ агентов',
    keyHint: 'AGENT_TOKEN вашего сервера. Приложение его не увидит.',
    wrongKey: 'Ключ не подошёл. Попробуйте ещё раз.',
    allow: 'Разрешить',
    deny: 'Отмена',
    errorTitle: 'Не получилось войти',
    error: 'Запрос неверный или устарел. Вернитесь в приложение и подключите планер заново.',
  },
};

type Texts = (typeof TEXTS)['en'] & { lang: string };

export function textsFor(request: Request): Texts {
  const lang = /^ru\b/i.test(request.headers.get('Accept-Language') ?? '') ? 'ru' : 'en';
  return { lang, ...TEXTS[lang] };
}

/** Names and addresses come from the app that asks, so none of them is trusted. */
const escape = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const page = (lang: string, title: string, body: string) => `<!doctype html>
<html lang="${lang}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<style>
  :root { color-scheme: light dark; font: 17px/1.45 system-ui, sans-serif; }
  body { max-width: 26rem; margin: 12vh auto; padding: 0 1.25rem; overflow-wrap: anywhere; }
  h1 { font-size: 1.5rem; line-height: 1.25; }
  label { display: block; margin-top: 1.5rem; font-weight: 600; }
  input { box-sizing: border-box; width: 100%; margin: .4rem 0; padding: .7rem; font: inherit; }
  small { opacity: .7; }
  .alert { font-weight: 600; color: light-dark(#b3261e, #ffb4ab); }
  button { margin: 1.25rem .5rem 0 0; padding: .7rem 1.25rem; font: inherit; }
</style>
<h1>${escape(title)}</h1>
${body}
</html>`;

export function consentPage(
  texts: Texts,
  app: ConsentDescription,
  handle: string,
  wrongKey: boolean,
): string {
  return page(
    texts.lang,
    texts.title(app.clientName),
    `<p><strong>${escape(texts.redirect(app.redirectHost))}</strong><br>${escape(texts.unverified)}</p>
<p>${escape(texts.rights)}</p>
${app.redirectIsLoopback ? `<p class="alert">${escape(texts.local)}</p>` : ''}
<form method="post">
  <input type="hidden" name="handle" value="${escape(handle)}">
  <label for="key">${escape(texts.key)}</label>
  <input id="key" name="key" type="password" autocomplete="off" required autofocus aria-describedby="hint">
  <small id="hint">${escape(texts.keyHint)}</small>
  ${wrongKey ? `<p class="alert" role="alert">${escape(texts.wrongKey)}</p>` : ''}
  <div><button name="decision" value="allow">${escape(texts.allow)}</button><button name="decision" value="deny" formnovalidate>${escape(texts.deny)}</button></div>
</form>`,
  );
}

export const errorPage = (texts: Texts) =>
  page(texts.lang, texts.errorTitle, `<p>${escape(texts.error)}</p>`);
