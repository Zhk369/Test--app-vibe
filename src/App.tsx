import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft, ArrowRight, BookOpen, Check, CheckCircle2, ChevronDown, Clock3,
  Flag, GraduationCap, Moon, RotateCcw, Sun, TimerOff, X, Zap,
} from 'lucide-react'

type Question = {
  id: string | number
  question: string
  options: string[]
  correctIndex: number
  explanation: string
  lang: string
  topic?: string
}

type QuestionFile = {
  path: string
  name: string
  title?: string
  description?: string
  questions: Question[]
}

type Mode = 'exam' | 'blitz' | 'custom'
type ExplanationMode = 'immediate' | 'end' | 'never'
type RunQuestion = Question & { options: string[]; correctIndex: number }
type RunConfig = {
  mode: Mode
  lang: string
  filePaths: string[]
  count: number
  timeLimit: number | null
  explanationMode: ExplanationMode
  shuffleOptions: boolean
  allowBack: boolean
}
type RunState = {
  config: RunConfig
  questions: RunQuestion[]
  answers: (number | null)[]
  visited: boolean[]
  flagged: boolean[]
  current: number
  startedAt: number
  secondsLeft: number | null
  finished: boolean
  elapsedSeconds: number
}

const rawQuestionFiles = import.meta.glob('./questions/*.json', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isQuestion(value: unknown): value is Question {
  if (!isRecord(value)) return false
  return (
    (typeof value.id === 'string' || typeof value.id === 'number') &&
    typeof value.question === 'string' &&
    Array.isArray(value.options) &&
    value.options.length >= 2 &&
    value.options.every((option) => typeof option === 'string') &&
    Number.isInteger(value.correctIndex) &&
    (value.correctIndex as number) >= 0 &&
    (value.correctIndex as number) < value.options.length &&
    typeof value.explanation === 'string' &&
    typeof value.lang === 'string' &&
    value.lang.trim().length > 0 &&
    (value.topic === undefined || typeof value.topic === 'string')
  )
}

function loadQuestionFiles(): { files: QuestionFile[]; warnings: string[] } {
  const files: QuestionFile[] = []
  const warnings: string[] = []

  for (const [path, content] of Object.entries(rawQuestionFiles)) {
    const name = path.split('/').pop() ?? path
    try {
      const parsed: unknown = JSON.parse(content)
      if (
        !isRecord(parsed) ||
        !Array.isArray(parsed.questions) ||
        !parsed.questions.every(isQuestion) ||
        (parsed.title !== undefined && typeof parsed.title !== 'string') ||
        (parsed.description !== undefined && typeof parsed.description !== 'string')
      ) {
        warnings.push(`${name}: структура файла или одного из вопросов не соответствует схеме.`)
        continue
      }
      files.push({
        path,
        name,
        title: typeof parsed.title === 'string' ? parsed.title : undefined,
        description: typeof parsed.description === 'string' ? parsed.description : undefined,
        questions: parsed.questions,
      })
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'неизвестная ошибка разбора'
      warnings.push(`${name}: не удалось прочитать JSON (${detail}).`)
    }
  }

  return { files, warnings }
}

const loaded = loadQuestionFiles()
const MODES: { id: Mode; title: string; description: string; icon: typeof GraduationCap }[] = [
  { id: 'exam', title: 'Экзамен', description: '40 вопросов · 40 минут', icon: GraduationCap },
  { id: 'blitz', title: 'Блиц', description: '15 вопросов · быстрый темп', icon: Zap },
  { id: 'custom', title: 'Своя тренировка', description: 'Настройте тест под себя', icon: BookOpen },
]

function shuffle<T>(items: T[]): T[] {
  const result = [...items]
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1))
    ;[result[index], result[swapIndex]] = [result[swapIndex], result[index]]
  }
  return result
}

function formatTime(seconds: number): string {
  const minutes = Math.floor(Math.max(0, seconds) / 60)
  const remainder = Math.max(0, seconds) % 60
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
}

function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    window.localStorage.getItem('quiz-theme') === 'dark' ? 'dark' : 'light',
  )
  const [selectedMode, setSelectedMode] = useState<Mode>('exam')
  const languages = useMemo(
    () => [...new Set(loaded.files.flatMap((file) => file.questions.map((question) => question.lang)))].sort(),
    [],
  )
  const [language, setLanguage] = useState(languages[0] ?? '')
  const [selectedFiles, setSelectedFiles] = useState<string[]>(loaded.files.map((file) => file.path))
  const [customCount, setCustomCount] = useState(10)
  const [customMinutes, setCustomMinutes] = useState(10)
  const [noTimer, setNoTimer] = useState(false)
  const [explanationMode, setExplanationMode] = useState<ExplanationMode>('immediate')
  const [shuffleOptions, setShuffleOptions] = useState(true)
  const [allowBack, setAllowBack] = useState(true)
  const [run, setRun] = useState<RunState | null>(null)
  const [resultFilter, setResultFilter] = useState<'all' | 'wrong' | 'correct'>('all')
  const [showSources, setShowSources] = useState(true)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    window.localStorage.setItem('quiz-theme', theme)
  }, [theme])

  const selectedQuestionPool = useMemo(
    () => loaded.files
      .filter((file) => selectedFiles.includes(file.path))
      .flatMap((file) => file.questions)
      .filter((question) => question.lang === language),
    [selectedFiles, language],
  )

  useEffect(() => {
    setCustomCount((count) => Math.min(Math.max(1, count), Math.max(1, selectedQuestionPool.length)))
  }, [selectedQuestionPool.length])

  const finishRun = useCallback(() => {
    setRun((current) => {
      if (!current || current.finished) return current
      const elapsedSeconds = Math.max(0, Math.floor((Date.now() - current.startedAt) / 1000))
      return {
        ...current,
        finished: true,
        elapsedSeconds: current.config.timeLimit === null
          ? elapsedSeconds
          : Math.min(elapsedSeconds, current.config.timeLimit * 60),
      }
    })
  }, [])

  const requestFinish = useCallback(() => {
    if (window.confirm('Завершить тест и перейти к результатам?')) finishRun()
  }, [finishRun])

  useEffect(() => {
    if (!run || run.finished || run.secondsLeft === null) return
    const timer = window.setInterval(() => {
      setRun((current) => {
        if (
          !current ||
          current.finished ||
          current.secondsLeft === null ||
          current.config.timeLimit === null
        ) return current
        const timeLimitSeconds = current.config.timeLimit * 60
        const remainingSeconds = Math.max(
          0,
          Math.ceil((current.startedAt + timeLimitSeconds * 1000 - Date.now()) / 1000),
        )
        if (remainingSeconds === 0) {
          return {
            ...current,
            secondsLeft: 0,
            finished: true,
            elapsedSeconds: timeLimitSeconds,
          }
        }
        return { ...current, secondsLeft: remainingSeconds }
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [run?.finished, run?.secondsLeft === null, run?.startedAt])

  const startRun = (overrideCount?: number) => {
    const expectedCount = selectedMode === 'exam' ? 40 : selectedMode === 'blitz' ? 15 : customCount
    const count = overrideCount ?? expectedCount
    if (!selectedQuestionPool.length) return
    const sampled = shuffle(selectedQuestionPool).slice(0, count)
    const questions = sampled.map((question) => {
      if (!shuffleOptions) return { ...question, options: [...question.options] }
      const indexedOptions = shuffle(question.options.map((option, index) => ({ option, index })))
      return {
        ...question,
        options: indexedOptions.map(({ option }) => option),
        correctIndex: indexedOptions.findIndex(({ index }) => index === question.correctIndex),
      }
    })
    const timeLimit = selectedMode === 'exam'
      ? 40
      : selectedMode === 'blitz'
        ? (noTimer ? null : 10)
        : (noTimer ? null : customMinutes)
    setResultFilter('all')
    setRun({
      config: {
        mode: selectedMode,
        lang: language,
        filePaths: [...selectedFiles],
        count,
        timeLimit,
        explanationMode: selectedMode === 'exam' ? 'end' : selectedMode === 'blitz' ? 'immediate' : explanationMode,
        shuffleOptions,
        allowBack: selectedMode === 'exam' || selectedMode === 'blitz' || allowBack,
      },
      questions,
      answers: Array(questions.length).fill(null),
      visited: Array.from({ length: questions.length }, (_, index) => index === 0),
      flagged: Array(questions.length).fill(false),
      current: 0,
      startedAt: Date.now(),
      secondsLeft: timeLimit === null ? null : timeLimit * 60,
      finished: false,
      elapsedSeconds: 0,
    })
  }

  const requestStart = () => {
    if (selectedQuestionPool.length === 0) return
    const requested = selectedMode === 'exam' ? 40 : selectedMode === 'blitz' ? 15 : customCount
    if (requested > selectedQuestionPool.length) {
      const accepted = window.confirm(
        `В выбранных файлах для языка «${language}» доступно только ${selectedQuestionPool.length} ${pluralQuestions(selectedQuestionPool.length)}. Начать тест с максимально доступным количеством (${selectedQuestionPool.length})?`,
      )
      if (accepted) startRun(selectedQuestionPool.length)
      return
    }
    startRun()
  }

  const answerQuestion = (index: number) => {
    setRun((current) => {
      if (
        !current ||
        current.finished ||
        current.answers[current.current] !== null ||
        index < 0 ||
        index >= current.questions[current.current].options.length
      ) return current
      const answers = [...current.answers]
      answers[current.current] = index
      return { ...current, answers }
    })
  }

  const moveTo = (index: number) => {
    setRun((current) => {
      if (!current || current.finished) return current
      if (!current.config.allowBack && index < current.current) return current
      const next = Math.min(Math.max(0, index), current.questions.length - 1)
      const visited = [...current.visited]
      if (next > current.current) {
        for (let skipped = current.current + 1; skipped < next; skipped += 1) visited[skipped] = true
      }
      visited[current.current] = true
      visited[next] = true
      return { ...current, current: next, visited }
    })
  }

  const toggleFlag = () => {
    setRun((current) => {
      if (!current || current.finished) return current
      const flagged = [...current.flagged]
      flagged[current.current] = !flagged[current.current]
      return { ...current, flagged }
    })
  }

  useEffect(() => {
    if (!run || run.finished) return
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target
      if (target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      if (/^[1-4]$/.test(event.key)) {
        event.preventDefault()
        answerQuestion(Number(event.key) - 1)
      } else if (event.key === 'Enter' || event.key === 'ArrowRight') {
        event.preventDefault()
        if (run.current === run.questions.length - 1) {
          requestFinish()
          return
        }
        setRun((current) => {
          if (!current || current.finished) return current
          const answered = current.answers[current.current] !== null
          if (current.config.mode === 'exam' || answered) {
            const next = current.current + 1
            if (next >= current.questions.length) return current
            const visited = [...current.visited]
            visited[next] = true
            return { ...current, current: next, visited }
          }
          return current
        })
      } else if (event.key === 'ArrowLeft' && run.config.allowBack) {
        event.preventDefault()
        moveTo(run.current - 1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [run, requestFinish])

  if (run) {
    return (
      <main className="app-shell">
        <Header theme={theme} onThemeChange={() => setTheme(theme === 'light' ? 'dark' : 'light')} />
        {run.finished
          ? <Results run={run} filter={resultFilter} setFilter={setResultFilter} onRetry={() => {
            const config = run.config
            setSelectedMode(config.mode)
            setLanguage(config.lang)
            setSelectedFiles(config.filePaths)
            setCustomCount(config.count)
            setShuffleOptions(config.shuffleOptions)
            setAllowBack(config.allowBack)
            setExplanationMode(config.explanationMode)
            setNoTimer(config.timeLimit === null)
            if (config.timeLimit !== null && config.mode === 'custom') setCustomMinutes(config.timeLimit)
            const sample = shuffle(loaded.files.filter((file) => config.filePaths.includes(file.path)).flatMap((file) => file.questions).filter((question) => question.lang === config.lang)).slice(0, config.count)
            setRun(createRunFromQuestions(sample, config))
          }} onHome={() => setRun(null)} />
          : <TestRunner
            run={run}
            onAnswer={answerQuestion}
            onMove={moveTo}
            onFlag={toggleFlag}
            onFinish={requestFinish}
          />}
      </main>
    )
  }

  return (
    <main className="app-shell">
      <Header theme={theme} onThemeChange={() => setTheme(theme === 'light' ? 'dark' : 'light')} />
      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow"><span className="eyebrow-dot" /> ТВОЯ ПРАКТИКА — ТВОЙ ТЕМП</div>
          <h1>Знания становятся<br /><span>уверенностью.</span></h1>
          <p>Подготовьтесь к экзамену или потренируйтесь в своём ритме. Выберите вопросы и начните.</p>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" />
          <div className="art-card"><GraduationCap size={43} strokeWidth={1.6} /><span>Учись<br />каждый день</span></div>
          <div className="art-badge"><Check size={17} /> <span>Ты справишься!</span></div>
          <div className="art-spark spark-one">✳</div><div className="art-spark spark-two">✦</div>
        </div>
      </section>

      <section className="setup-card">
        <div className="section-heading">
          <div><div className="section-kicker">НАСТРОЙКА</div><h2>Как будем тренироваться?</h2></div>
          <div className="step-count">ШАГ <strong>01</strong> <span>/</span> 02</div>
        </div>

        <div className="mode-grid">
          {MODES.map(({ id, title, description, icon: Icon }) => (
            <button type="button" className={`mode-card ${selectedMode === id ? 'selected' : ''}`} key={id} onClick={() => setSelectedMode(id)}>
              <span className="mode-icon"><Icon size={20} /></span>
              <span className="mode-text"><strong>{title}</strong><small>{description}</small></span>
              <span className="radio-dot">{selectedMode === id && <span />}</span>
            </button>
          ))}
        </div>

        <div className="settings-divider" />
        <div className="section-heading compact-heading">
          <div><div className="section-kicker">СОДЕРЖАНИЕ</div><h2>Выберите вопросы</h2></div>
          <span className="pool-total"><BookOpen size={16} /> {selectedQuestionPool.length} доступно</span>
        </div>

        <div className="filters-row">
          <label className="field-label">Язык вопросов
            <span className="select-wrap">
              <select value={language} onChange={(event) => setLanguage(event.target.value)} disabled={!languages.length}>
                {languages.map((lang) => <option value={lang} key={lang}>{lang.toUpperCase()}</option>)}
              </select><ChevronDown size={16} />
            </span>
          </label>
          <button type="button" className="source-toggle" onClick={() => setShowSources((value) => !value)}>
            Источники ({loaded.files.length}) <ChevronDown size={16} className={showSources ? 'chevron-open' : ''} />
          </button>
        </div>

        {showSources && <div className="sources-panel">
          <div className="sources-actions"><span>Файлы с вопросами</span><div>
            <button type="button" onClick={() => setSelectedFiles(loaded.files.map((file) => file.path))}>Выбрать все</button>
            <span>·</span><button type="button" onClick={() => setSelectedFiles([])}>Снять все</button>
          </div></div>
          {loaded.files.length ? loaded.files.map((file) => {
            const count = file.questions.filter((question) => question.lang === language).length
            return <label className="source-item" key={file.path}>
              <input type="checkbox" checked={selectedFiles.includes(file.path)} onChange={(event) => setSelectedFiles((current) => event.target.checked ? [...current, file.path] : current.filter((path) => path !== file.path))} />
              <span className="custom-checkbox"><Check size={12} /></span>
              <span className="source-name"><strong>{file.title ?? file.name}</strong><small>{file.name}</small></span>
              <span className="source-count">{count} {pluralQuestions(count)}</span>
            </label>
          }) : <p className="empty-note">В папке src/questions пока нет корректных файлов.</p>}
        </div>}

        {loaded.warnings.length > 0 && <div className="warning-box" role="status">
          <strong>Некоторые файлы не удалось загрузить</strong>
          {loaded.warnings.map((warning) => <span key={warning}>{warning}</span>)}
        </div>}

        {selectedMode === 'custom' && <div className="custom-settings">
          <div className="field-label"><span>Количество вопросов</span><span className="number-setting">
            <input aria-label="Количество вопросов числом" type="number" min={1} max={Math.max(1, selectedQuestionPool.length)} value={customCount} onChange={(event) => setCustomCount(Math.min(Math.max(1, Number(event.target.value) || 1), Math.max(1, selectedQuestionPool.length)))} />
            <span>из {selectedQuestionPool.length}</span>
          </span><input aria-label="Количество вопросов ползунком" className="range-input" type="range" min={1} max={Math.max(1, selectedQuestionPool.length)} value={Math.min(customCount, Math.max(1, selectedQuestionPool.length))} onChange={(event) => setCustomCount(Number(event.target.value))} /></div>
          <div className="field-label"><span>Время на тест</span>
            <div className="inline-input"><input aria-label="Минуты на тест" type="number" min={1} max={240} value={customMinutes} disabled={noTimer} onChange={(event) => setCustomMinutes(Math.min(240, Math.max(1, Number(event.target.value) || 1)))} /><span>минут</span>
              <SwitchRow label="Без таймера" checked={noTimer} onChange={setNoTimer} />
            </div>
          </div>
          <label className="field-label">Пояснения
            <select className="plain-select" value={explanationMode} onChange={(event) => setExplanationMode(event.target.value as ExplanationMode)}>
              <option value="immediate">Сразу после ответа</option><option value="end">Только в конце теста</option><option value="never">Не показывать</option>
            </select>
          </label>
          <div className="toggle-settings">
            <SwitchRow label="Перемешивать варианты ответа" checked={shuffleOptions} onChange={setShuffleOptions} />
            <SwitchRow label="Разрешить возвращаться к вопросам" checked={allowBack} onChange={setAllowBack} />
          </div>
        </div>}

        {selectedMode === 'blitz' && <div className="blitz-settings">
          <span><Clock3 size={16} /> 10 минут на 15 вопросов</span>
          <SwitchRow label="Без таймера" checked={noTimer} onChange={setNoTimer} />
        </div>}

        <div className="start-row">
          <div className="start-summary"><span className="summary-icon"><BookOpen size={17} /></span><span><strong>{selectedQuestionPool.length} вопросов</strong><small>{language ? `Язык: ${language.toUpperCase()}` : 'Выберите язык'}</small></span></div>
          <button className="primary-button" type="button" onClick={requestStart} disabled={!selectedQuestionPool.length}>
            Начать {selectedMode === 'exam' ? 'экзамен' : selectedMode === 'blitz' ? 'блиц' : 'тренировку'} <ArrowRight size={17} />
          </button>
        </div>
      </section>

      <footer className="footer-note"><span>Сделано для уверенной подготовки</span><span>Ваши результаты хранятся только в этой вкладке</span></footer>
    </main>
  )
}

function createRunFromQuestions(sampled: Question[], config: RunConfig): RunState {
  const questions = sampled.map((question) => {
    if (!config.shuffleOptions) return { ...question, options: [...question.options] }
    const indexedOptions = shuffle(question.options.map((option, index) => ({ option, index })))
    return { ...question, options: indexedOptions.map(({ option }) => option), correctIndex: indexedOptions.findIndex(({ index }) => index === question.correctIndex) }
  })
  return {
    config,
    questions,
    answers: Array(questions.length).fill(null),
    visited: Array.from({ length: questions.length }, (_, index) => index === 0),
    flagged: Array(questions.length).fill(false),
    current: 0,
    startedAt: Date.now(),
    secondsLeft: config.timeLimit === null ? null : config.timeLimit * 60,
    finished: false,
    elapsedSeconds: 0,
  }
}

function pluralQuestions(count: number): string {
  const lastTwo = count % 100
  const last = count % 10
  if (lastTwo >= 11 && lastTwo <= 14) return 'вопросов'
  if (last === 1) return 'вопрос'
  if (last >= 2 && last <= 4) return 'вопроса'
  return 'вопросов'
}

function Header({ theme, onThemeChange }: { theme: 'light' | 'dark'; onThemeChange: () => void }) {
  return <header className="topbar">
    <a className="brand" href="#" aria-label="Тестовая — на главную"><span className="brand-mark"><Check size={17} strokeWidth={3} /></span><span>тестовая<span className="brand-period">.</span></span></a>
    <div className="topbar-right"><span className="local-badge"><span /> ЛОКАЛЬНОЕ ПРИЛОЖЕНИЕ</span><button className="theme-button" type="button" onClick={onThemeChange} aria-label="Переключить тему">{theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}</button></div>
  </header>
}

function SwitchRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="switch-label"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /><span className="switch" />{label}</label>
}

function TestRunner({ run, onAnswer, onMove, onFlag, onFinish }: {
  run: RunState
  onAnswer: (index: number) => void
  onMove: (index: number) => void
  onFlag: () => void
  onFinish: () => void
}) {
  const question = run.questions[run.current]
  const answer = run.answers[run.current]
  const correct = answer === question.correctIndex
  const showFeedback = run.config.mode === 'blitz' || (run.config.mode === 'custom' && run.config.explanationMode === 'immediate')
  const answeredCount = run.answers.filter((value) => value !== null).length
  const isLast = run.current === run.questions.length - 1
  const progress = ((run.current + 1) / run.questions.length) * 100
  const questionStatus = run.answers.map((value, index) => value !== null ? 'answered' : run.visited[index] ? 'skipped' : '')

  return <section className="runner">
    <div className="runner-topline"><button className="back-link" type="button" onClick={onFinish}><ArrowLeft size={16} /> Завершить тест</button>
      <div className="runner-meta"><span className={`mode-pill ${run.config.mode}`}>{run.config.mode === 'exam' ? 'ЭКЗАМЕН' : run.config.mode === 'blitz' ? 'БЛИЦ' : 'СВОЯ ТРЕНИРОВКА'}</span>
        {run.secondsLeft !== null ? <span className={`timer ${run.secondsLeft < 300 ? 'timer-low' : ''}`}><Clock3 size={17} /> {formatTime(run.secondsLeft)}</span> : <span className="timer"><TimerOff size={17} /> Без таймера</span>}
      </div>
    </div>
    <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
    <div className="runner-layout">
      <div className="question-content">
        <div className="question-meta"><span>ВОПРОС {String(run.current + 1).padStart(2, '0')} <i>/</i> {String(run.questions.length).padStart(2, '0')}</span>
          <button className={`flag-button ${run.flagged[run.current] ? 'flag-active' : ''}`} type="button" onClick={onFlag}><Flag size={16} fill={run.flagged[run.current] ? 'currentColor' : 'none'} /> {run.flagged[run.current] ? 'Отмечен' : 'Отметить сложным'}</button>
        </div>
        {question.topic && <span className="topic-tag">{question.topic}</span>}
        <h1 className="question-title">{question.question}</h1>
        <div className="options-list">
          {question.options.map((option, index) => {
            const selected = answer === index
            const correctOption = showFeedback && answer !== null && index === question.correctIndex
            const wrongOption = showFeedback && selected && !correct
            return <button type="button" key={`${question.id}-${index}`} className={`option-card ${selected ? 'option-selected' : ''} ${correctOption ? 'option-correct' : ''} ${wrongOption ? 'option-wrong' : ''}`} onClick={() => onAnswer(index)} disabled={answer !== null}>
              <span className="option-key">{index + 1}</span><span>{option}</span>
              {correctOption && <CheckCircle2 className="option-result-icon" size={19} />}
              {wrongOption && <X className="option-result-icon" size={19} />}
            </button>
          })}
        </div>
        {showFeedback && answer !== null && <div className={`feedback-box ${correct ? 'feedback-correct' : 'feedback-wrong'}`}>
          <strong>{correct ? 'Верно!' : 'Пока неверно'}</strong>
          <span>{correct ? question.explanation : `Правильный ответ: ${question.options[question.correctIndex]}. ${question.explanation}`}</span>
        </div>}
        <div className="question-navigation">
          <button className="secondary-button" type="button" onClick={() => onMove(run.current - 1)} disabled={run.current === 0 || !run.config.allowBack}><ArrowLeft size={16} /> Назад</button>
          <span className="keyboard-hint"><kbd>1</kbd>–<kbd>4</kbd> ответ <span>·</span> <kbd>Enter</kbd> далее</span>
          <button className="primary-button" type="button" onClick={() => {
            if (isLast) onFinish()
            else onMove(run.current + 1)
          }} disabled={answer === null && run.config.mode !== 'exam'}>
            {isLast ? 'Завершить' : 'Далее'} <ArrowRight size={16} />
          </button>
        </div>
      </div>
      <aside className="question-sidebar">
        <div className="sidebar-heading"><strong>Ваш прогресс</strong><span>{answeredCount}/{run.questions.length}</span></div>
        <div className="sidebar-progress"><span style={{ width: `${(answeredCount / run.questions.length) * 100}%` }} /></div>
        <div className="question-grid">{run.questions.map((_, index) => <button key={index} type="button" className={`question-number ${questionStatus[index]} ${run.current === index ? 'current' : ''} ${run.flagged[index] ? 'flagged' : ''}`} onClick={() => onMove(index)} disabled={!run.config.allowBack && index < run.current} aria-label={`Вопрос ${index + 1}${run.answers[index] !== null ? ', отвечен' : ', не отвечен'}`}>{index + 1}</button>)}</div>
        <div className="legend"><span><i className="legend-dot done-dot" />Отвечен</span><span><i className="legend-dot skipped-dot" />Пропущен</span><span><Flag size={12} />Сложный</span></div>
        <button className="finish-link" type="button" onClick={onFinish}>Завершить тест <ArrowRight size={14} /></button>
      </aside>
    </div>
  </section>
}

function Results({ run, filter, setFilter, onRetry, onHome }: {
  run: RunState
  filter: 'all' | 'wrong' | 'correct'
  setFilter: (filter: 'all' | 'wrong' | 'correct') => void
  onRetry: () => void
  onHome: () => void
}) {
  const correctCount = run.answers.reduce<number>((count, answer, index) => count + (answer !== null && answer === run.questions[index].correctIndex ? 1 : 0), 0)
  const percentage = Math.round((correctCount / run.questions.length) * 100)
  const title = percentage >= 80 ? 'Отличная работа!' : percentage >= 50 ? 'Хороший результат!' : 'Практика ведёт к цели'
  const filtered = run.questions.map((question, index) => ({ question, answer: run.answers[index], index })).filter(({ question, answer }) => {
    const isCorrect = answer === question.correctIndex
    return filter === 'all' || (filter === 'correct' && isCorrect) || (filter === 'wrong' && !isCorrect)
  })
  return <section className="results">
    <div className="result-hero">
      <div className="result-icon"><CheckCircle2 size={30} /></div><div className="section-kicker">ТЕСТ ЗАВЕРШЁН</div><h1>{title}</h1>
      <p>Вы ответили правильно на <strong>{correctCount}</strong> из <strong>{run.questions.length}</strong> вопросов.</p>
      <div className="result-stats"><div><strong>{percentage}%</strong><span>РЕЗУЛЬТАТ</span></div><div><strong>{correctCount}<small>/{run.questions.length}</small></strong><span>ПРАВИЛЬНО</span></div><div><strong>{formatTime(run.elapsedSeconds)}</strong><span>ЗАТРАЧЕНО</span></div></div>
      <div className="result-actions"><button className="primary-button" type="button" onClick={onRetry}><RotateCcw size={16} /> Пройти ещё раз</button><button className="secondary-button" type="button" onClick={onHome}>На главную</button></div>
    </div>
    <div className="review-section">
      <div className="review-heading"><div><div className="section-kicker">РАЗБОР</div><h2>Ответы и пояснения</h2></div><div className="review-filters">
        <button className={filter === 'all' ? 'filter-active' : ''} type="button" onClick={() => setFilter('all')}>Все <span>{run.questions.length}</span></button>
        <button className={filter === 'wrong' ? 'filter-active' : ''} type="button" onClick={() => setFilter('wrong')}>Ошибки <span>{run.questions.length - correctCount}</span></button>
        <button className={filter === 'correct' ? 'filter-active' : ''} type="button" onClick={() => setFilter('correct')}>Верные <span>{correctCount}</span></button>
      </div></div>
      <div className="review-list">{filtered.length ? filtered.map(({ question, answer, index }) => {
        const isCorrect = answer === question.correctIndex
        const canShowExplanation = run.config.mode === 'exam' || run.config.explanationMode === 'end'
        return <article className={`review-card ${isCorrect ? 'review-right' : 'review-error'}`} key={`${question.id}-${index}`}>
          <div className="review-card-title"><span className={`answer-mark ${isCorrect ? 'mark-right' : 'mark-error'}`}>{isCorrect ? <Check size={15} /> : <X size={15} />}</span><div><span className="review-index">ВОПРОС {String(index + 1).padStart(2, '0')}</span><h3>{question.question}</h3></div></div>
          <div className="review-answer"><span>Ваш ответ</span><strong>{answer === null ? 'Не отвечено' : question.options[answer]}</strong></div>
          {!isCorrect && <div className="review-answer correct-answer"><span>Правильный ответ</span><strong>{question.options[question.correctIndex]}</strong></div>}
          {canShowExplanation && <p className="review-explanation">{question.explanation}</p>}
          {question.topic && <span className="topic-tag">{question.topic}</span>}
        </article>
      }) : <div className="empty-note result-empty">В этой категории пока нет вопросов.</div>}</div>
    </div>
  </section>
}

export default App
