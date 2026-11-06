# SKYNET — актуальная передача проекта

Дата: 06.11.2026, 17:37 МСК. Статус: **частично выполнено**.

## Контрольная точка

- Репозиторий: https://github.com/evgenkola123-droid/-SKYNET
- Ветка: feature/ai-router-v1-20261105; PR #1 открыт как draft, base main, не объединён.
- Последний проверенный коммит реализации: a4caf8008774f60c34d94a5b22f7811784e59bec.
- Push CI: https://github.com/evgenkola123-droid/-SKYNET/actions/runs/42186173043 — success; Docker, container acceptance, backup/restore и recovery реально выполнены.
- PR CI: https://github.com/evgenkola123-droid/-SKYNET/actions/runs/42186178210 — success; перечисленные контейнерные шаги skipped. Не смешивать эти два запуска.
- 83 runtime/integration + 12 router = 95 тестов, 0 ошибок. Контейнер: 615 утверждений, 0 ошибок; восстановление десяти таблиц; ready 503 при остановке БД и 200 после восстановления.
- Сопроводительный коммит документации/текстов интерфейса проверяется CI отдельно. Его SHA и результат записываются в журнал после успешного push.

## Текущее устройство

React/Vite + Express/TypeScript + PostgreSQL accounts, owner-scoped хранилище, scrypt, cookie/CSRF. В legacy сохраняется совместимость общего пароля; тестовый стенд должен использовать AUTH_MODE=accounts. Миграции 1–6, Telegram pairing/inbox/outbox и ручные workers, AI Router и роли/reviewer. Коммерческого биллинга нет.

Исправлены повторное использование Telegram update_id, гонка claim/unlink, оживление очереди после relink, неограниченная активная очередь, неполная проверка миграций, отсутствие ограниченного signal у Telegram AI. Одноразовый PostgreSQL permit расходуется до сети, общий для HTTP/Telegram/reviewer; ошибка и рестарт его не возвращают. Telegram AI CLI требует --apply --allow-paid-api --limit=1. Production guard нельзя отключить. После rollback всей БД permit требует внешней сверки.

## Статусы этапов

4 — аккаунты/изоляция/миграции реализованы и автоматические проверки пройдены; Amvera приёмка отсутствует.
5 — роли, шаблоны и reviewer реализованы, тесты пройдены; живой провайдер/UI не проверены.
6 — код Telegram и CI проверены, реальная интеграция ещё не принята.
7 — не реализован; начинать после успешной живой приёмки этапа 6.
8 — частично: Docker, readiness, CI restore/recovery/load и эксплуатационная документация; не закрыт целиком.

## Блокировка и следующая задача

Браузер Work открывает Amvera, но показывает форму входа. Нужна действующая безопасная авторизация; техническую настройку затем выполняет исполнитель. Никаких изменений в Amvera в этом аудите не было. 0 реальных Telegram/Z.ai вызовов. Историческое разрешение на один платный вызов не считать проверенно неиспользованным без журнала провайдера/сервера либо нового явного подтверждения.

Следующая конкретная задача: авторизоваться → проверить существующие SKYNETAI/skynet-test-db и расходы → подключить feature-ветку → Docker/окружение/тестовые миграции → HTTPS/ready/пользователи → реальный Telegram и один подтверждённый AI вызов. Не создавать платные ресурсы, не увеличивать расходы, не трогать production/main и не merge PR.

## Документы и доказательства

- [Полный аудит](docs/FINAL_AUDIT.md)
- [Результаты тестов](docs/TEST_RESULTS.md)
- [Развёртывание и архитектура](docs/DEPLOYMENT.md)
- [Незавершённые задачи](docs/REMAINING_TASKS.md)
- [Исторический handoff](docs/history/PROJECT_HANDOFF_before_2026-11-06.md) — сохранён без изменений; устаревшие запреты и статусы не описывают текущую авторизацию и код.
- Журнал: https://docs.google.com/document/d/1XntmIL4NYXZK8zd5b0h-YELDeIPkToeONskryxpCpcM/edit
- Итоговый отчёт: https://docs.google.com/document/d/1xPJiiU7T9VFdoIaE1L6z_Hp_j3BPI9jiaJ45QCy5hnc/edit
- Архитектура: https://docs.google.com/document/d/1fKDtb0DWUI-7hu32Em9GpKhHwPahDv_LLUIbyksKnbs/edit

Запись во внешнюю память подтверждать повторным чтением, а не наличием ссылок. Участие владельца требуется для входа в Amvera. Готовность тестового SKYNETAI и production не подтверждена.
