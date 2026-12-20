# Быстрый запуск из терминала

Инструкция для первого запуска проекта на Windows, macOS или Linux. Приложение запускается локально и не требует базы данных, сервера или глобальной установки зависимостей проекта.

## 1. Установите Node.js и npm

Нужен Node.js версии **20.19 или новее** либо **22.12 или новее**. npm устанавливается вместе с Node.js.

### Windows (PowerShell)

Установите текущую LTS-версию через `winget`:

```powershell
winget install --id OpenJS.NodeJS.LTS -e
```

Закройте и заново откройте PowerShell, затем проверьте установку:

```powershell
node --version
npm --version
```

### macOS (Terminal)

Если у вас установлен Homebrew:

```bash
brew install node
```

Либо установите LTS-версию с официального сайта Node.js: <https://nodejs.org/>. После установки проверьте команды:

```bash
node --version
npm --version
```

### Linux (bash или zsh)

Установите `nvm` — менеджер версий Node.js — и Node.js 22:

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
```

Откройте новое окно терминала. Если команда `nvm` не появилась, загрузите настройки своей оболочки:

```bash
source ~/.bashrc
```

Для zsh вместо этого выполните:

```bash
source ~/.zshrc
```

Установите Node.js и проверьте версии:

```bash
nvm install 22
nvm use 22
node --version
npm --version
```

## 2. Откройте папку проекта

Если вы скачали и распаковали архив, перейдите в его папку. Замените путь на фактическое расположение проекта:

```bash
cd /путь/к/Test-app-vibe
```

В Windows PowerShell, например:

```powershell
cd "$HOME\Downloads\Test-app-vibe"
```

Убедитесь, что в папке есть `package.json`:

```bash
ls
```

В PowerShell для просмотра файлов также можно использовать `Get-ChildItem`.

## 3. Установите зависимости и запустите сайт

Находясь в папке проекта, выполните:

```bash
npm ci
npm run dev
```

Откройте адрес, который появится в терминале. Обычно это <http://localhost:5173/>. Пока сайт нужен, не закрывайте окно с работающей командой `npm run dev`. Остановить сервер можно сочетанием `Ctrl+C`.

## Проверка production-сборки

Чтобы проверить TypeScript и собрать production-версию:

```bash
npm run build
```

Для локального просмотра собранной версии:

```bash
npm run preview
```

## Если установка не удалась

- Проверьте версии командами `node --version` и `npm --version`; версия Node.js должна соответствовать требованиям выше.
- Запускайте `npm ci` из папки, где находится `package.json`.
- Если зависимости повреждены или установка была прервана, повторно выполните `npm ci`.
- `npm ci` устанавливает зависимости из `package-lock.json`; глобально устанавливать React, Vite или TypeScript не нужно.
