# SKYNET — фактические результаты испытаний

Проверенный код: `a4caf8008774f60c34d94a5b22f7811784e59bec`. Повторная проверка 06.11.2026 выполнена по GitHub API, шагам jobs, реальным логам и метаданным артефакта. Тесты не запускаются повторно только ради восстановления временных локальных логов.

## Матрица CI для одного SHA

| Запуск | Событие | Типы/сборка | Runtime/PG | Router | Docker | Container acceptance | Restore/recovery |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [42186173043](https://github.com/evgenkola123-droid/-SKYNET/actions/runs/42186173043) | push | success | 83/83 | 12/12 | success | success | success |
| [42186178210](https://github.com/evgenkola123-droid/-SKYNET/actions/runs/42186178210) | pull_request | success | success | success | skipped | skipped | skipped |

PR-run нельзя использовать как доказательство исполнения контейнерных проверок. Push-run содержит успешные шаги Build actual Docker runtime; Migrate isolated CI database and run container acceptance; PostgreSQL backup restore and network recovery. Повторный запуск не требуется: исполнение уже доказано логами.

## Автоматические тесты

95 разных тестов: 83 runtime/integration и 12 router, 0 неуспешных. Дополнительный повтор тестов в Docker не увеличивает это число.

Runtime включает аккаунты, сессии, CSRF, ограничение входа, owner-scoped доступ, миграции, роли/инструменты/reviewer, Telegram pairing/inbox/outbox, запрет дублей, изоляцию и сетевые ошибки. В CI для PostgreSQL integration используется PostgreSQL 17.11. Тесты Docker build используют локальный тестовый драйвер; runtime контейнера подключается к настоящему CI PostgreSQL.

В `tests/audit-regressions.test.ts` шесть регрессий: stale claim после unlink; relink и старая очередь; общий replay ID; предел pending inbox; пропуск промежуточной миграции; ограниченный AbortSignal Telegram AI. Четыре сценария `tests/ai-test-permit.test.ts` проверяют атомарность и невозможность повторного создания допуска, общий допуск HTTP/reviewer/Telegram, расходование при ошибке/timeout и обязательный лимит CLI/production.

[Названия и строки результатов из логов](evidence/audit-tests.txt). Исходный локальный red-run 73 pass / 6 fail был зафиксирован в предыдущей части работы, но его временный лог не пережил сессию. Он не выдаётся за заново полученное доказательство. Текущее исправленное состояние подтверждено CI.

## Docker, PostgreSQL и нагрузка

- Реальный образ по существующему Dockerfile собран, запущен от non-root, PostgreSQL мигрирован, ready вернул 200.
- Два синтетических пользователя; вход, изоляция данных, webhook с фиктивными payload, очередь и повтор одного update_id. Отсутствующий AI-ключ не приводит к внешнему вызову.
- 615 утверждений сценария, 0 ошибок. Включают 200 чтений состояния с тремя проверками каждого ответа; это не 615 независимых тестов.
- Нагрузка: 200 запросов, concurrency 10, duration 314 ms; p50 13 ms, p95 27 ms, p99 46 ms. Только localhost CI, без внешних API; не SLA и не измерение Amvera.
- pg_dump custom → pg_restore --exit-on-error в отдельную CI-базу. Отпечатки десяти таблиц совпали: accounts, workspaces, sessions, schema_migrations, telegram_pairing, telegram_links, telegram_updates, telegram_inbox, telegram_outbox, ai_test_permit. Некоторые таблицы были пустыми.
- PostgreSQL остановлен: /api/ready=503, /api/health=200. После старта БД /api/ready=200 без перезапуска приложения.
- Обращений к настоящим Telegram и Z.ai: 0.

Лог: https://github.com/evgenkola123-droid/-SKYNET/actions/runs/42186173043/job/127786923292

Router log: https://github.com/evgenkola123-droid/-SKYNET/actions/runs/42186173043/job/127786923038

Артефакт: https://github.com/evgenkola123-droid/-SKYNET/actions/runs/42186173043/artifacts/13488360075

Артефакт container-acceptance, ID 13488360075, 302 bytes; создан 06.11.2026 08:17:06 UTC; expires 04.02.2027. Digest `sha256:533a5714177257c20f134921c805cbf92d1338a08487e3c8e708007d886c0d99` получен из GitHub API. Извлечённые числа без срока хранения артефакта: [container-acceptance.json](evidence/container-acceptance.json).

## Не проверено

Развёртывание и реальные настройки Amvera, skynet-test-db, HTTPS, mobile/desktop UI, Telegram Bot API end-to-end, реальный Z.ai и провайдерный журнал расходов. Не подтверждена готовность к тестовой эксплуатации в Amvera или production. Подробности: [REMAINING_TASKS.md](REMAINING_TASKS.md).

## Сопроводительный коммит

Этот документ, актуальный handoff, env-example и уточнение текста Auto публикуются отдельным коммитом feature-ветки. Его фактический SHA и отдельный CI фиксируются в Google Drive после завершения запуска; результаты исходного a4caf800 не приписываются новому SHA автоматически.

## Локальная проверка сопроводительных изменений

После уточнения двух текстов Auto выполнены 83 runtime/integration теста (PGlite), 12 router, TypeScript project build и проверки frontend/API, Vite build и сборка API — успешно. Runtime duration 229780.855393 ms, router duration 374.379824 ms; это продолжительность тестов, не показатель производительности продукта. [Вывод локальных тестов](evidence/continuation-tests.txt).

Первоначальная команда pnpm run build:amvera остановилась до сборки: доступный runtime pnpm хотел пересоздать node_modules и отказался без TTY (ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY). Исправлений продуктового кода для этого не потребовалось: все команды существующего build:amvera выполнены напрямую через установленные tsc/vite/node, exit 0. Пин pnpm 10.30.1 и frozen install проверяются отдельным CI нового коммита. Предупреждение Vite о sourcemap tooltip.tsx осталось неблокирующим; build успешен.

Исторические PROJECT_HANDOFF.md и WORK_TASK.md сохранены побайтово; локальные ссылки документов и git diff --check проверены.

## Обновление 07.11.2026 — привязка Telegram в интерфейсе

До изменений два теста нового контракта выдачи ссылки и проверки имени бота завершились ошибкой. После изменений локально пройдены 85 runtime/integration и 12 router (97 тестов), TypeScript и сборки клиента/API. Исходный HTML pattern логина вызывал SyntaxError в режиме v из-за дефиса в символьном классе; дефис экранирован. Браузерный сценарий проверяет validity.patternMismatch на недопустимом имени.

Для push CI добавлен отдельный шаг Chrome с независимыми контекстами 390 × 844 и 1280 × 900. Он проверяет регистрацию и навигацию, истечение срока и замену кода, применение кода через локальный webhook с синтетическим сообщением, изоляцию, повторный вход и отвязку. Скриншоты создаются до выдачи или после погашения кода. Внешняя сеть из страниц блокируется. Этот сценарий не обращается к Telegram или Z.ai и не проверяет Safari/физический iPhone. Фактические ссылки и результат запуска на SHA нового коммита записываются в журнал после завершения CI.

[Локальный вывод](evidence/telegram-ui-tests.txt).
