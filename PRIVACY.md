# Privacy Policy — Gemini Chat Tokens & Limits

*Last updated: 2026-12-02* · [Русский ниже](#политика-конфиденциальности)

Gemini Chat Tokens & Limits ("the extension") is an open-source browser extension. This policy describes what data it handles.

## What the extension accesses

- **Page content on `https://gemini.google.com/*`.** The extension reads the text of the open chat and of your draft **only to count its length** and estimate tokens. It does not store this text and does not send it anywhere.
- **Your Gemini usage limits.** The extension reads them from `https://gemini.google.com/usage` and from one read-only internal request (`VxUbXb`) to `gemini.google.com`. Both requests go to Google under your existing session, the same way as when you open the usage page yourself.

## What is stored, and where

Everything is stored only in `chrome.storage.local` in your browser, on your device:

- settings (selected context window, collapsed state);
- the last measured limit percentages and reset times;
- per-chat counters, keyed by the chat ID from the page URL: share of limits used, number of turns, estimated token counts, first and last activity time.

No prompt or response text, no account identifiers and no authentication tokens are stored.

## What is shared

**Nothing.** The extension has no servers, no analytics and no telemetry. It makes no network requests other than the two requests to `gemini.google.com` described above. The developer receives no data.

## How to delete your data

Remove the extension at `chrome://extensions`. This deletes all data in its `chrome.storage.local`.

## Changes

Changes to this policy are published in this file in the project repository.

## Contact

Open an issue in the project's GitHub repository.

---

# Политика конфиденциальности

*Обновлено: 2026-12-02*

Gemini Chat Tokens & Limits («расширение») — браузерное расширение с открытым исходным кодом. Здесь описано, с какими данными оно работает.

## К чему расширение получает доступ

- **Содержимое страниц `https://gemini.google.com/*`.** Расширение читает текст открытого чата и черновика **только чтобы измерить длину** и оценить число токенов. Этот текст не сохраняется и никуда не отправляется.
- **Ваши лимиты использования Gemini.** Расширение читает их со страницы `https://gemini.google.com/usage` и из одного внутреннего read-only запроса (`VxUbXb`) к `gemini.google.com`. Оба запроса уходят в Google в вашей текущей сессии, так же, как при ручном открытии страницы лимитов.

## Что хранится и где

Всё хранится только в `chrome.storage.local` вашего браузера, на вашем устройстве:

- настройки (выбранное окно контекста, свёрнута ли панель);
- последние замеры процентов лимитов и время сброса;
- счётчики по чатам (ключ — ID чата из адреса страницы): доля потраченного лимита, число ходов, оценка токенов, время первой и последней активности.

Тексты запросов и ответов, идентификаторы аккаунта и токены авторизации не сохраняются.

## Что передаётся третьим лицам

**Ничего.** У расширения нет серверов, аналитики и телеметрии. Кроме двух описанных запросов к `gemini.google.com`, оно не делает никаких сетевых запросов. Разработчик не получает никаких данных.

## Как удалить данные

Удалите расширение на странице `chrome://extensions`. Вместе с ним удалятся все данные в его `chrome.storage.local`.

## Изменения

Изменения этой политики публикуются в этом файле в репозитории проекта.

## Контакты

Создайте issue в репозитории проекта на GitHub.
