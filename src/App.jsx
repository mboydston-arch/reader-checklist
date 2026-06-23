import { useState, useEffect, useCallback } from 'react'
import { supabase } from './supabaseClient'
import { READER_BOOKS, NYT_ONLY_BOOKS } from './books'

const DEFAULT_NAMES = ['E', 'K', 'M']

function titleColor(lists) {
  if (lists.includes('reader') && lists.includes('nyt')) return '#1a7a1a'
  return '#1a1a1a'
}

export default function App() {
  const [checks, setChecks] = useState({})      // { book_id: { r1, r2, r3 } }
  const [names, setNames] = useState(DEFAULT_NAMES)
  const [editingName, setEditingName] = useState(null)
  const [nameInput, setNameInput] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  // Load initial state
  useEffect(() => {
    async function load() {
      try {
        const [{ data: rows, error: e1 }, { data: nameRows, error: e2 }] =
          await Promise.all([
            supabase.from('checklist').select('book_id,reader1_read,reader2_read,reader3_read'),
            supabase.from('reader_names').select('id,name').order('id'),
          ])
        if (e1) throw e1
        if (e2) throw e2

        const map = {}
        for (const r of rows) {
          map[r.book_id] = { r1: r.reader1_read, r2: r.reader2_read, r3: r.reader3_read }
        }
        setChecks(map)

        if (nameRows && nameRows.length === 3) {
          setNames(nameRows.map(r => r.name))
        }
      } catch (err) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [])

  // Realtime subscriptions
  useEffect(() => {
    const channel = supabase
      .channel('realtime-checklist')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'checklist' }, payload => {
        const r = payload.new
        setChecks(prev => ({
          ...prev,
          [r.book_id]: { r1: r.reader1_read, r2: r.reader2_read, r3: r.reader3_read }
        }))
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'reader_names' }, payload => {
        const r = payload.new
        setNames(prev => {
          const next = [...prev]
          next[r.id - 1] = r.name
          return next
        })
      })
      .subscribe()

    return () => supabase.removeChannel(channel)
  }, [])

  const toggle = useCallback(async (bookId, readerKey) => {
    const col = readerKey === 'r1' ? 'reader1_read' : readerKey === 'r2' ? 'reader2_read' : 'reader3_read'
    const current = checks[bookId]?.[readerKey] ?? false

    // Optimistic update
    setChecks(prev => ({
      ...prev,
      [bookId]: { ...(prev[bookId] ?? { r1: false, r2: false, r3: false }), [readerKey]: !current }
    }))

    const { error } = await supabase
      .from('checklist')
      .update({ [col]: !current })
      .eq('book_id', bookId)

    if (error) {
      // Roll back
      setChecks(prev => ({
        ...prev,
        [bookId]: { ...(prev[bookId] ?? { r1: false, r2: false, r3: false }), [readerKey]: current }
      }))
    }
  }, [checks])

  const startEditName = (i) => {
    setEditingName(i)
    setNameInput(names[i])
  }

  const saveName = async (i) => {
    const trimmed = nameInput.trim() || DEFAULT_NAMES[i]
    setNames(prev => { const n = [...prev]; n[i] = trimmed; return n })
    setEditingName(null)
    await supabase.from('reader_names').update({ name: trimmed }).eq('id', i + 1)
  }

  const counts = [0, 1, 2].map(i => {
    const key = ['r1', 'r2', 'r3'][i]
    return READER_BOOKS.reduce((sum, b) => sum + (checks[b.book_id]?.[key] ? 1 : 0), 0)
  })

  if (loading) return <div className="loading">Loading checklist…</div>
  if (error) return <div className="error">Error: {error}<br/>Check your Supabase environment variables.</div>

  return (
    <div className="app">
      <header className="site-header">
        <h1>The Reader Top 100 — Reading Checklist</h1>
      </header>

      <div className="sticky-bar">
        <div className="counts">
          {names.map((name, i) => (
            <span key={i} className="count-item">
              {editingName === i ? (
                <span className="name-edit">
                  <input
                    autoFocus
                    value={nameInput}
                    onChange={e => setNameInput(e.target.value)}
                    onBlur={() => saveName(i)}
                    onKeyDown={e => { if (e.key === 'Enter') saveName(i); if (e.key === 'Escape') setEditingName(null) }}
                    className="name-input"
                  />
                </span>
              ) : (
                <button className="name-btn" onClick={() => startEditName(i)} title="Click to rename">
                  {name}
                </button>
              )}
              <span className="count-num">{counts[i]}</span>
              {i < 2 && <span className="sep"> · </span>}
            </span>
          ))}
          <span className="count-suffix"> / 100 books read</span>
        </div>
        <div className="legend">
          <span className="legend-black">■ Our list only</span>
          <span className="legend-green">■ On both lists</span>
          <span className="legend-red">■ NYT only</span>
        </div>
      </div>

      <main>
        <section className="reader-section">
          <h2>The Reader Top 100</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th className="col-num">#</th>
                  <th className="col-title">Title / Author</th>
                  {names.map((name, i) => (
                    <th key={i} className="col-check">{name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {READER_BOOKS.map((book, idx) => {
                  const both = book.lists.includes('nyt')
                  const color = both ? '#1a7a1a' : '#1a1a1a'
                  const rowChecks = checks[book.book_id] ?? { r1: false, r2: false, r3: false }
                  return (
                    <tr key={book.book_id} className={idx % 2 === 1 ? 'row-alt' : ''}>
                      <td className="col-num">{idx + 1}</td>
                      <td className="col-title">
                        <span className="book-title" style={{ color }}>{book.title}</span>
                        <span className="book-author">{book.author}</span>
                        {both && <span className="also-nyt" title="Also on NYT 100 Best Books of the 21st Century">NYT</span>}
                      </td>
                      {['r1', 'r2', 'r3'].map(key => (
                        <td key={key} className="col-check">
                          <input
                            type="checkbox"
                            checked={rowChecks[key] ?? false}
                            onChange={() => toggle(book.book_id, key)}
                            className="check"
                          />
                        </td>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="nyt-section">
          <h2>Also on the NYT 100 Best Books of the 21st Century</h2>
          <p className="nyt-note">
            These 59 books appear on the NYT list but not on our reading list — shown here for reference.
            <span className="nyt-caveat"> (Note: 2 of the 100 NYT titles could not be confirmed from available sources; this list has 98 of 100.)</span>
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th className="col-num">#</th>
                  <th>Title / Author</th>
                </tr>
              </thead>
              <tbody>
                {NYT_ONLY_BOOKS.map((book, idx) => (
                  <tr key={book.book_id} className={idx % 2 === 1 ? 'row-alt' : ''}>
                    <td className="col-num">{idx + 1}</td>
                    <td>
                      <span className="book-title" style={{ color: '#b91c1c' }}>{book.title}</span>
                      <span className="book-author">{book.author}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  )
}
