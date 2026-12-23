import { addDays, type TaskDraft } from '@planner/shared';
import type { SQLiteDatabase } from 'expo-sqlite';

import { addNote, createProject, createTask } from './repository';

/** Sample content for trying the app out before the first agent is connected. */
export async function loadDemoData(db: SQLiteDatabase, today: string, russian: boolean) {
  const say = (ru: string, en: string) => (russian ? ru : en);
  const by = (agentName: string) => ({ origin: 'agent', agentName }) as const;
  const draft = (values: Partial<TaskDraft> & { title: string }): TaskDraft => ({
    projectId: null,
    description: '',
    status: 'todo',
    priority: 'medium',
    income: 0,
    scheduledOn: null,
    scheduledTime: null,
    durationMinutes: null,
    dueOn: null,
    repeat: null,
    timesPerDay: 1,
    timesDone: 0,
    urgent: null,
    important: null,
    ...values,
  });

  const shop = await createProject(db, {
    name: say('Интернет-магазин', 'Online store'),
    description: '',
    color: 'teal',
  });
  const blog = await createProject(db, {
    name: say('Блог', 'Blog'),
    description: '',
    color: 'orange',
  });

  const payment = await createTask(
    db,
    draft({
      projectId: shop,
      title: say('Починить оплату на iOS Safari', 'Fix checkout on iOS Safari'),
      description: say(
        'Кнопка не срабатывает после возврата из банка. Готово, когда оплата проходит с первого раза.',
        'The button is dead after returning from the bank. Done when payment works first time.',
      ),
      status: 'in_progress',
      priority: 'highest',
      income: 4,
      scheduledOn: today,
      scheduledTime: '15:00',
      durationMinutes: 120,
      dueOn: today,
    }),
    by('claude-code'),
  );
  await addNote(
    db,
    payment,
    say(
      'Причина найдена: страница восстанавливается из кэша со старым состоянием.',
      'Cause found: the page is restored from cache with stale state.',
    ),
    by('claude-code'),
  );
  await createTask(
    db,
    draft({
      projectId: shop,
      title: say('Обновить тексты писем о доставке', 'Update delivery email copy'),
      priority: 'low',
      durationMinutes: 30,
      dueOn: addDays(today, -1),
    }),
  );
  await createTask(
    db,
    draft({
      projectId: shop,
      title: say('Спроектировать личный кабинет', 'Design the customer account'),
      priority: 'high',
      income: 2,
      scheduledOn: addDays(today, 4),
      durationMinutes: 240,
      dueOn: addDays(today, 12),
    }),
    by('codex'),
  );
  await createTask(
    db,
    draft({
      projectId: blog,
      title: say('Дописать статью про MCP', 'Finish the article about MCP'),
      priority: 'high',
      income: 1,
      scheduledOn: addDays(today, 1),
      scheduledTime: '10:30',
      durationMinutes: 180,
      dueOn: addDays(today, 2),
    }),
  );
  const letter = await createTask(
    db,
    draft({
      projectId: shop,
      title: say('Письмо клиентам о переезде склада', 'Email customers about the warehouse move'),
      status: 'in_review',
      income: 3,
      durationMinutes: 15,
      dueOn: addDays(today, 3),
    }),
    by('gemini-cli'),
  );
  await addNote(
    db,
    letter,
    say(
      'Черновик готов: «Со 2-го числа отправляем заказы с нового склада, доставка станет на день быстрее». Одобрите или напишите, что поправить.',
      'Draft ready: "From the 2nd we ship from a new warehouse, so delivery is a day faster." Approve it, or tell me what to change.',
    ),
    by('gemini-cli'),
  );
  const hosting = await createTask(
    db,
    draft({
      projectId: blog,
      title: say('Перенести блог на новый хостинг', 'Move the blog to a new host'),
      status: 'needs_input',
      priority: 'high',
    }),
    by('codex'),
  );
  await addNote(
    db,
    hosting,
    say(
      'Нужно решение: сохранить старые адреса статей или сделать короткие с перенаправлением?',
      'Decision needed: keep the old article URLs, or switch to short ones with redirects?',
    ),
    by('codex'),
  );
  await createTask(
    db,
    draft({
      projectId: blog,
      title: say('Сравнить темы подсветки кода', 'Compare code highlighting themes'),
      priority: 'lowest',
    }),
    by('claude-code'),
  );
}
