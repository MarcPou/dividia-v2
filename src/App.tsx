import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  CATEGORIES,
  GROUP_TYPES,
  type AppState,
  type Category,
  type Expense,
  type Friend,
  type Group,
  type GroupType,
} from './data/types'
import {
  addMember, addSettlement, createGroup, deleteExpense, deleteGroup, deleteSettlement,
  emptyMeta, invitePreview, joinGroup, linkEmail, loadAll, regenerateInvite, removeMember,
  renameMe, renameMember, saveExpense, signInWithEmail, signOut, subscribeChanges,
  updateGroup, type InvitePreview, type Meta,
} from './data/remote'
import { fmtDate, fmtEUR, friendBalance, groupNets, groupTotal, minimumPayments, sharesOf } from './lib/calc'
import { download, groupCsv, groupText } from './lib/export'

const PALETTE = ['#3730a3', '#ff6b6b', '#0e7490', '#b45309', '#15803d', '#7c3aed', '#be185d', '#334155']
const colorFor = (id: string, ids: string[]) => PALETTE[Math.max(0, ids.indexOf(id)) % PALETTE.length]

const CATEGORY_ICONS: Record<Category, string> = {
  Aliments: 'M4 10h16l-1.5 9h-13L4 10Zm3 0a5 5 0 0 1 10 0',
  Restaurants: 'M7 3v8M4 3v4a3 3 0 0 0 6 0V3M7 11v10M17 3c-2 0-3 3-3 6 0 2 1 3 3 3v9',
  'Autobús / tren': 'M5 16V6a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v10M5 16h14M5 16v3M19 16v3M7.5 13h.01M16.5 13h.01M5 10h14',
  Avió: 'M10.5 13.5 3 11l1.5-1.5L11 11l3.5-6.5a2.1 2.1 0 0 1 3.6 2L14.5 13l1.5 6.5L14.5 21l-2-5-4 2.5L7 17l3.5-3.5Z',
  Combustible: 'M5 21V6a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v15M3 21h14M15 10l3 3v5a2 2 0 0 0 4 0v-7l-3-3M8 8h4',
  Cotxe: 'M5 16 6.5 9.5A2 2 0 0 1 8.5 8h7a2 2 0 0 1 2 1.5L19 16M5 16h14M5 16v3M19 16v3M7.5 13h.01M16.5 13h.01',
  'Entrada activitat': 'M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 1 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 1 0 0-4V8Zm10 0v2m0 4v2',
  Hotel: 'M3 18v-8m0 4h18v4M3 14h18M6 10h4a2 2 0 0 1 2 2v2M21 18v2M3 18v2',
  Pàrquing: 'M5 21V4h7a5 5 0 0 1 0 10H5',
  Taxi: 'M6 16 7.5 9.5A2 2 0 0 1 9.5 8h5a2 2 0 0 1 2 1.5L18 16M6 16h12M6 16v3M18 16v3M9 5h6M7.5 13h.01M16.5 13h.01',
  Altre: 'M12 3l2.5 5.5L20 10l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-1.5L12 3Z',
}

const GROUP_ICONS: Record<GroupType, string> = {
  Viatge: '✈',
  Casa: '⌂',
  Parella: '♥',
  Feina: '⚑',
  Esdeveniment: '★',
  Altres: '●',
}

function Icon({ d, size = 22 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

function Logo() {
  return <img className="logo" src="/logo.svg" alt="" aria-hidden="true" width={46} height={46} />
}

function Avatar({ name, color }: { name: string; color: string }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('')
  return (
    <div className="avatar" style={{ background: color }} aria-hidden="true">
      {initials || '?'}
    </div>
  )
}

let sheetLockCount = 0
let sheetLockScrollY = 0

function useBodyScrollLock() {
  useEffect(() => {
    if (sheetLockCount === 0) {
      sheetLockScrollY = window.scrollY
      const body = document.body
      body.style.position = 'fixed'
      body.style.top = `-${sheetLockScrollY}px`
      body.style.left = '0'
      body.style.right = '0'
      body.style.width = '100%'
      body.style.overflow = 'hidden'
    }
    sheetLockCount += 1
    return () => {
      sheetLockCount -= 1
      if (sheetLockCount === 0) {
        const body = document.body
        body.style.position = ''
        body.style.top = ''
        body.style.left = ''
        body.style.right = ''
        body.style.width = ''
        body.style.overflow = ''
        window.scrollTo(0, sheetLockScrollY)
      }
    }
  }, [])
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useBodyScrollLock()
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={title}>
      <div className="sheet">
        <div className="sheet-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Tanca">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

const today = () => new Date().toISOString().slice(0, 10)

export interface Api {
  meta: Meta
  readOnly: boolean
  run: (fn: () => Promise<void>, okMessage?: string) => Promise<boolean>
  createGroup: (name: string, type: GroupType, date: string, myName: string) => Promise<string | null>
}

const CACHE_KEY = 'dividia-v2-cache'

function loadCache(): { state: AppState; meta: Meta } | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { state: AppState; meta: Meta }
    return parsed.state && parsed.meta ? parsed : null
  } catch {
    return null
  }
}

export default function App() {
  const [state, setState] = useState<AppState | null>(null)
  const [meta, setMeta] = useState<Meta>(emptyMeta)
  const [readOnly, setReadOnly] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [tab, setTab] = useState<'amics' | 'grups'>('grups')
  const [openGroupId, setOpenGroupId] = useState<string | null>(null)
  const [invite, setInvite] = useState<{ token: string; preview: InvitePreview } | null>(null)
  const inviteChecked = useRef(false)

  const reload = useCallback(async () => {
    try {
      const loaded = await Promise.race([
        loadAll(),
        new Promise<never>((_, reject) =>
          window.setTimeout(
            () => reject(new Error('El servidor triga massa a respondre. Comprova la connexió i torna-ho a provar.')),
            15000,
          ),
        ),
      ])
      setState(loaded.state)
      setMeta(loaded.meta)
      setReadOnly(false)
      setLoadError(null)
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(loaded))
      } catch {
        /* memòria plena: continuem sense còpia local */
      }
      return loaded
    } catch (e) {
      const cache = loadCache()
      if (cache) {
        setState(cache.state)
        setMeta(cache.meta)
        setReadOnly(true)
      } else {
        setLoadError(e instanceof Error ? e.message : 'No s’ha pogut connectar amb el servidor.')
      }
      return null
    }
  }, [])

  useEffect(() => {
    void reload()
    const unsubscribe = subscribeChanges(() => void reload())
    return unsubscribe
  }, [reload])

  // Enllaç d'invitació: ?invite=TOKEN
  useEffect(() => {
    if (inviteChecked.current) return
    inviteChecked.current = true
    const token = new URLSearchParams(window.location.search).get('invite')
    if (!token) return
    invitePreview(token)
      .then(async (preview) => {
        if (preview.already_member) {
          await reload()
          setOpenGroupId(preview.group_id)
          window.history.replaceState(null, '', window.location.pathname)
        } else {
          setInvite({ token, preview })
        }
      })
      .catch((e: unknown) => {
        setNotice(e instanceof Error ? e.message : 'Invitació no vàlida o caducada.')
        window.history.replaceState(null, '', window.location.pathname)
      })
  }, [reload])

  const run = useCallback(
    async (fn: () => Promise<void>, okMessage?: string): Promise<boolean> => {
      if (readOnly) {
        setNotice('Sense connexió amb el servidor: estàs en mode lectura. Torna-ho a provar quan es reactivi.')
        return false
      }
      try {
        await fn()
        await reload()
        if (okMessage) setNotice(okMessage)
        return true
      } catch (e) {
        setNotice(e instanceof Error ? e.message : 'Hi ha hagut un error.')
        return false
      }
    },
    [readOnly, reload],
  )

  const api: Api = {
    meta,
    readOnly,
    run,
    createGroup: async (name, type, date, myName) => {
      let id: string | null = null
      const ok = await run(async () => {
        id = await createGroup(name, type, date, myName)
      })
      return ok ? id : null
    },
  }

  const nameOf = (id: string) => state?.friends.find((f) => f.id === id)?.name ?? '—'
  const openGroup = state?.groups.find((g) => g.id === openGroupId) ?? null

  return (
    <div className="app">
      <header className="header">
        <Logo />
        <div>
          <h1>Dividia</h1>
          <p>Divideix despeses a parts iguals</p>
        </div>
      </header>

      {readOnly && (
        <div className="banner" role="status">
          Sense connexió amb el servidor. Veus l’última còpia desada en aquest dispositiu, en mode lectura.
          <button type="button" className="ghost small" onClick={() => void reload()}>
            Torna-ho a provar
          </button>
        </div>
      )}
      {notice && (
        <div className="notice" role="status">
          <span>{notice}</span>
          <button type="button" className="icon-btn" onClick={() => setNotice(null)} aria-label="Tanca l’avís">
            ✕
          </button>
        </div>
      )}

      <main className="main">
        {!state ? (
          loadError ? (
            <div className="empty">
              <p>No s’ha pogut connectar amb Dividia.</p>
              <p>{loadError}</p>
              <button type="button" className="primary" onClick={() => void reload()}>
                Torna-ho a provar
              </button>
            </div>
          ) : (
            <div className="empty">
              <p>Carregant…</p>
            </div>
          )
        ) : openGroup ? (
          <GroupDetail
            state={state}
            group={openGroup}
            api={api}
            nameOf={nameOf}
            onBack={() => setOpenGroupId(null)}
          />
        ) : tab === 'amics' ? (
          <Friends state={state} api={api} />
        ) : (
          <Groups state={state} api={api} onOpen={setOpenGroupId} />
        )}
      </main>

      {invite && (
        <JoinSheet
          token={invite.token}
          preview={invite.preview}
          myName={meta.myName}
          onClose={() => {
            setInvite(null)
            window.history.replaceState(null, '', window.location.pathname)
          }}
          onJoined={async (groupId) => {
            setInvite(null)
            window.history.replaceState(null, '', window.location.pathname)
            await reload()
            setOpenGroupId(groupId)
          }}
        />
      )}

      <nav className="bottom-nav" aria-label="Menú principal">
        <button
          type="button"
          className={tab === 'amics' && !openGroup ? 'active' : ''}
          onClick={() => {
            setTab('amics')
            setOpenGroupId(null)
          }}
        >
          <Icon d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm13 10v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" />
          Amics
        </button>
        <button
          type="button"
          className={tab === 'grups' || openGroup ? 'active' : ''}
          onClick={() => {
            setTab('grups')
            setOpenGroupId(null)
          }}
        >
          <Icon d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm14 10v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" />
          Grups
        </button>
      </nav>
    </div>
  )
}

function JoinSheet({
  token,
  preview,
  myName,
  onClose,
  onJoined,
}: {
  token: string
  preview: InvitePreview
  myName: string
  onClose: () => void
  onJoined: (groupId: string) => Promise<void>
}) {
  const [newName, setNewName] = useState(myName)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const join = async (memberId: string | null) => {
    setBusy(true)
    setError(null)
    try {
      const groupId = await joinGroup(token, memberId, memberId ? null : newName.trim())
      await onJoined(groupId)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No s’ha pogut entrar al grup.')
      setBusy(false)
    }
  }

  return (
    <Sheet title={`T’han convidat a «${preview.name}»`} onClose={onClose}>
      <div className="form">
        <p className="muted">
          {preview.type} · {fmtDate(preview.date)} · {preview.members.length} membres
          {preview.members.length > 0 && <>: {preview.members.map((m) => m.name).join(', ')}</>}
        </p>
        {preview.unclaimed.length > 0 && (
          <>
            <p>
              <strong>Qui ets?</strong> Tria el teu nom si ja hi ets:
            </p>
            {preview.unclaimed.map((m) => (
              <button
                key={m.id}
                type="button"
                className="secondary big"
                disabled={busy}
                onClick={() => void join(m.id)}
              >
                Sóc {m.name}
              </button>
            ))}
            <p className="muted">O si no hi ets, afegeix-t’hi amb el teu nom:</p>
          </>
        )}
        <label>
          El teu nom
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Com et dius?" autoFocus={preview.unclaimed.length === 0} />
        </label>
        <button type="button" className="primary big" disabled={busy || !newName.trim()} onClick={() => void join(null)}>
          Entra al grup
        </button>
        {error && <p className="negative">{error}</p>}
        <p className="muted">
          Entres com a convidat, sense compte ni contrasenya. Aquest dispositiu et recordarà com a «jo».
        </p>
      </div>
    </Sheet>
  )
}

function Friends({ state, api }: { state: AppState; api: Api }) {
  const [editing, setEditing] = useState<Friend | null>(null)
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState<string | null>(null)
  const ids = state.friends.map((f) => f.id)
  const others = state.friends.filter((f) => f.id !== state.meId)
  const me = state.friends.find((f) => f.id === state.meId)

  /** On puc canviar el nom: jo mateix, o un membre encara sense reclamar. */
  const editableGroupOf = (friend: Friend): string | null => {
    if (friend.id === state.meId) return ''
    for (const g of state.groups) {
      const m = api.meta.members[`${g.id}:${friend.id}`]
      if (m && !m.claimed) return g.id
    }
    return null
  }

  const sendLink = async (mode: 'link' | 'signin') => {
    if (!email.trim()) return
    const ok = await api.run(async () => {
      if (mode === 'link') await linkEmail(email.trim())
      else await signInWithEmail(email.trim())
    })
    if (ok) {
      setSent(
        mode === 'link'
          ? 'T’hem enviat un correu per confirmar-lo. Obre l’enllaç en aquest dispositiu i el compte quedarà desat.'
          : 'T’hem enviat un enllaç d’accés. Obre’l en aquest dispositiu per entrar amb el teu compte.',
      )
      setEmail('')
    }
  }

  return (
    <section>
      <div className="section-head">
        <h2>Amics</h2>
      </div>

      <div className="account-card">
        <strong>{me?.name && me.name !== 'Jo' ? me.name : 'El teu compte'}</strong>
        {api.meta.isAnonymous ? (
          <>
            <p className="muted">
              Ara entres com a convidat en aquest dispositiu. Desa el compte amb el teu correu per
              recuperar els grups si canvies de mòbil: t’enviarem un enllaç, sense contrasenya.
            </p>
            <div className="invite-row">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nom@exemple.cat"
                aria-label="El teu correu"
              />
              <button type="button" className="primary" disabled={!email.trim()} onClick={() => void sendLink('link')}>
                Desa’l
              </button>
            </div>
            <button type="button" className="ghost small" disabled={!email.trim()} onClick={() => void sendLink('signin')}>
              Ja tinc compte desat: envia’m l’enllaç d’accés
            </button>
            <p className="muted">
              Atenció: si entres amb un compte desat, els grups creats com a convidat en aquest
              dispositiu no s’hi traslladen.
            </p>
          </>
        ) : (
          <>
            <p className="muted">Compte desat amb {api.meta.email}. Pots entrar des de qualsevol dispositiu amb l’enllaç que t’enviem al correu.</p>
            <button
              type="button"
              className="ghost small"
              onClick={() => void api.run(async () => { await signOut() })}
            >
              Tanca la sessió en aquest dispositiu
            </button>
          </>
        )}
        {sent && <p className="positive">{sent}</p>}
      </div>

      {others.length === 0 ? (
        <div className="empty">
          <p>Encara no comparteixes grups amb ningú.</p>
          <p>Crea un grup i comparteix l’enllaç d’invitació per WhatsApp: qui l’obri hi entrarà des del seu mòbil.</p>
        </div>
      ) : (
        <ul className="list">
          {state.friends.map((f) => {
            const isMe = state.meId === f.id
            const balance = state.meId && !isMe ? friendBalance(state, state.meId, f.id) : 0
            const canEdit = editableGroupOf(f) !== null
            return (
              <li key={f.id} className="row">
                <div className="friend-main">
                  <Avatar name={f.name} color={colorFor(f.id, ids)} />
                  <span className="row-main">
                    <strong>
                      {f.name} {isMe && <span className="badge">jo</span>}
                    </strong>
                    <small>
                      {isMe
                        ? api.meta.isAnonymous
                          ? 'Convidat en aquest dispositiu'
                          : (api.meta.email ?? '')
                        : state.groups.filter((g) => g.memberIds.includes(f.id)).map((g) => g.name).join(', ')}
                    </small>
                  </span>
                </div>
                <div className="row-side">
                  {isMe ? (
                    <span className="muted">Tu</span>
                  ) : balance > 0 ? (
                    <span className="positive">Et deu {fmtEUR(balance)}</span>
                  ) : balance < 0 ? (
                    <span className="negative">Deus {fmtEUR(-balance)}</span>
                  ) : (
                    <span className="muted">Saldat</span>
                  )}
                </div>
                {canEdit && (
                  <button
                    type="button"
                    className="edit-pencil"
                    onClick={() => setEditing(f)}
                    aria-label={`Edita ${f.name}`}
                    title={`Edita ${f.name}`}
                  >
                    <Icon d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z M15 5l4 4" size={20} />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {editing && (
        <EditFriendSheet
          friend={editing}
          groupId={editableGroupOf(editing) ?? ''}
          isMe={editing.id === state.meId}
          api={api}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  )
}

function EditFriendSheet({
  friend,
  groupId,
  isMe,
  api,
  onClose,
}: {
  friend: Friend
  groupId: string
  isMe: boolean
  api: Api
  onClose: () => void
}) {
  const [name, setName] = useState(friend.name)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    const ok = await api.run(async () => {
      if (isMe) await renameMe(name.trim())
      else await renameMember(api.meta, groupId, friend.id, name.trim())
    })
    if (ok) onClose()
  }
  return (
    <Sheet title={isMe ? 'El teu nom' : 'Edita l’amic'} onClose={onClose}>
      <form onSubmit={submit} className="form">
        <label>
          Nom
          <input value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
        </label>
        <p className="muted">
          {isMe
            ? 'Aquest nom es veurà a tots els grups on participes.'
            : 'Aquesta persona encara no ha entrat amb el seu dispositiu; quan obri l’enllaç d’invitació podrà reclamar aquest nom.'}
        </p>
        <button type="submit" className="primary big">
          Desa
        </button>
      </form>
    </Sheet>
  )
}

function Groups({ state, api, onOpen }: { state: AppState; api: Api; onOpen: (id: string) => void }) {
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [type, setType] = useState<GroupType>('Viatge')
  const [date, setDate] = useState(today())
  const [myName, setMyName] = useState(api.meta.myName)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    const id = await api.createGroup(name.trim(), type, date, myName.trim())
    if (id) {
      setName('')
      setCreating(false)
      onOpen(id)
    }
  }

  return (
    <section>
      <div className="section-head">
        <h2>Grups</h2>
        <button type="button" className="primary" onClick={() => setCreating(true)}>
          + Nou grup
        </button>
      </div>
      {state.groups.length === 0 ? (
        <div className="empty">
          <p>Encara no tens cap grup.</p>
          <p>Crea’n un per a una sortida, un viatge o la casa, i convida-hi la gent amb l’enllaç del grup.</p>
        </div>
      ) : (
        <ul className="list">
          {state.groups.map((g) => {
            const myNet = state.meId ? (groupNets(state, g).get(state.meId) ?? 0) : 0
            return (
              <li key={g.id}>
                <button type="button" className="row clickable" onClick={() => onOpen(g.id)}>
                  <div className="avatar group-avatar" aria-hidden="true">
                    {GROUP_ICONS[g.type]}
                  </div>
                  <div className="row-main">
                    <strong>{g.name}</strong>
                    <small>
                      {g.type} · {fmtDate(g.date)} · {g.memberIds.length} membres
                    </small>
                  </div>
                  <div className="row-side">
                    {myNet > 0 ? (
                      <span className="positive">Et deuen {fmtEUR(myNet)}</span>
                    ) : myNet < 0 ? (
                      <span className="negative">Deus {fmtEUR(-myNet)}</span>
                    ) : (
                      <span className="muted">Saldat</span>
                    )}
                    <small>{fmtEUR(groupTotal(state, g.id))} en total</small>
                  </div>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {creating && (
        <Sheet title="Nou grup" onClose={() => setCreating(false)}>
          <form onSubmit={submit} className="form">
            <label>
              Nom
              <input value={name} onChange={(e) => setName(e.target.value)} required autoFocus placeholder="Nom del grup" />
            </label>
            <label>
              Tipus
              <select value={type} onChange={(e) => setType(e.target.value as GroupType)}>
                {GROUP_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {GROUP_ICONS[t]} {t}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Data
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </label>
            {!api.meta.myName && (
              <label>
                El teu nom
                <input value={myName} onChange={(e) => setMyName(e.target.value)} required placeholder="Com et dius?" />
              </label>
            )}
            <button type="submit" className="primary big">
              Crea el grup
            </button>
            <p className="muted">Després podràs compartir l’enllaç d’invitació del grup per WhatsApp.</p>
          </form>
        </Sheet>
      )}
    </section>
  )
}

function GroupDetail({
  state,
  group,
  api,
  nameOf,
  onBack,
}: {
  state: AppState
  group: Group
  api: Api
  nameOf: (id: string) => string
  onBack: () => void
}) {
  const [showSummary, setShowSummary] = useState(false)
  const [sheet, setSheet] = useState<'members' | 'expense' | 'export' | 'edit' | null>(null)
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null)

  const expenses = useMemo(
    () =>
      state.expenses
        .filter((e) => e.groupId === group.id)
        .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)),
    [state.expenses, group.id],
  )
  const nets = groupNets(state, group)
  const payments = minimumPayments(nets)
  const settlements = state.settlements.filter((s) => s.groupId === group.id)

  return (
    <section>
      <button type="button" className="ghost back" onClick={onBack}>
        ← Grups
      </button>
      <div className="group-title">
        <div className="avatar group-avatar big" aria-hidden="true">
          {GROUP_ICONS[group.type]}
        </div>
        <div>
          <h2>{group.name}</h2>
          <small>
            {group.type} · {fmtDate(group.date)}
          </small>
        </div>
      </div>

      <div className="total-card">
        <span>Total del grup</span>
        <strong>{fmtEUR(groupTotal(state, group.id))}</strong>
        <small>{expenses.length} despeses</small>
      </div>

      <div className="three-buttons">
        <button type="button" className={showSummary ? 'primary' : 'secondary'} onClick={() => setShowSummary((v) => !v)}>
          Resum i gràfiques
        </button>
        <button type="button" className="secondary" onClick={() => setSheet('export')}>
          Exporta
        </button>
        <button type="button" className="secondary" onClick={() => setSheet('edit')}>
          Edita
        </button>
      </div>

      {showSummary && <Summary state={state} group={group} nameOf={nameOf} onClose={() => setShowSummary(false)} />}

      <div className="section-head">
        <h3>Membres</h3>
        <button type="button" className="ghost" onClick={() => setSheet('members')}>
          Convida i membres
        </button>
      </div>
      {group.memberIds.length === 0 ? (
        <div className="empty">
          <p>Aquest grup encara no té membres.</p>
          <p>Afegeix-ne des dels teus amics per poder-hi posar despeses.</p>
        </div>
      ) : (
        <div className="chips">
          {group.memberIds.map((id) => (
            <span key={id} className="chip">
              <Avatar name={nameOf(id)} color={colorFor(id, group.memberIds)} />
              {nameOf(id)}
              {state.meId === id ? ' (jo)' : ''}
              {!api.meta.members[`${group.id}:${id}`]?.claimed && <small className="muted"> sense reclamar</small>}
            </span>
          ))}
        </div>
      )}

      {group.memberIds.length > 0 && (
        <button
          type="button"
          className="primary big add-expense"
          onClick={() => {
            setEditingExpense(null)
            setSheet('expense')
          }}
        >
          + Afegir despesa
        </button>
      )}

      <h3>Qui deu a qui</h3>
      {payments.length === 0 ? (
        <p className="muted">Tot saldat. Ningú no deu res.</p>
      ) : (
        <ul className="list">
          {payments.map((p, i) => (
            <li key={i} className="row">
              <div className="row-main">
                <strong>
                  {nameOf(p.fromId)} → {nameOf(p.toId)}
                </strong>
              </div>
              <span className="amount">{fmtEUR(p.amountCents)}</span>
              <button
                type="button"
                className="ghost small"
                onClick={() =>
                  void api.run(() => addSettlement(api.meta, group.id, p.fromId, p.toId, p.amountCents), 'Pagament marcat.')
                }
              >
                Marca pagat
              </button>
            </li>
          ))}
        </ul>
      )}
      {settlements.length > 0 && (
        <>
          <h4>Pagaments fets</h4>
          <ul className="list">
            {settlements.map((s) => (
              <li key={s.id} className="row">
                <div className="row-main">
                  {nameOf(s.fromId)} ha pagat a {nameOf(s.toId)}
                  <small>{fmtDate(s.paidAt.slice(0, 10))}</small>
                </div>
                <span className="amount">{fmtEUR(s.amountCents)}</span>
                <button
                  type="button"
                  className="ghost small"
                  onClick={() => void api.run(() => deleteSettlement(s.id), 'Pagament desfet.')}
                >
                  Desfés
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <h3>Despeses</h3>
      {expenses.length === 0 ? (
        <p className="muted">Encara no hi ha despeses en aquest grup.</p>
      ) : (
        <ul className="list">
          {expenses.map((e) => (
            <li key={e.id} className="row">
              <div className="category-badge" title={e.category}>
                <Icon d={CATEGORY_ICONS[e.category]} size={20} />
              </div>
              <div className="row-main">
                <strong>{e.description}</strong>
                <small>
                  {fmtDate(e.date)} · {e.category} · paga {nameOf(e.payerId)} · entre {e.sharerIds.length}
                </small>
              </div>
              <span className="amount">{fmtEUR(e.amountCents)}</span>
              <button
                type="button"
                className="ghost small"
                onClick={() => {
                  setEditingExpense(e)
                  setSheet('expense')
                }}
              >
                Edita
              </button>
            </li>
          ))}
        </ul>
      )}

      {sheet === 'members' && (
        <MembersSheet state={state} group={group} api={api} nameOf={nameOf} onClose={() => setSheet(null)} />
      )}
      {sheet === 'expense' && (
        <ExpenseSheet
          state={state}
          group={group}
          expense={editingExpense}
          api={api}
          nameOf={nameOf}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'export' && (
        <Sheet title={`Exporta «${group.name}»`} onClose={() => setSheet(null)}>
          <div className="form">
            <button
              type="button"
              className="primary big"
              onClick={() => download(`dividia-${group.name}.txt`, groupText(state, group), 'text/plain;charset=utf-8')}
            >
              Baixa el resum en text (.txt)
            </button>
            <button
              type="button"
              className="secondary big"
              onClick={() => download(`dividia-${group.name}.csv`, groupCsv(state, group), 'text/csv;charset=utf-8')}
            >
              Baixa les despeses en CSV
            </button>
            <button
              type="button"
              className="secondary big"
              onClick={async () => {
                const text = groupText(state, group)
                if (navigator.share) {
                  try {
                    await navigator.share({ title: `Dividia · ${group.name}`, text })
                  } catch {
                    /* cancel·lat per l’usuari */
                  }
                } else {
                  await navigator.clipboard?.writeText(text)
                }
              }}
            >
              Comparteix el resum
            </button>
            <p className="muted">El resum inclou saldos, qui deu a qui i totes les despeses del grup.</p>
          </div>
        </Sheet>
      )}
      {sheet === 'edit' && (
        <EditGroupSheet
          group={group}
          api={api}
          isOwner={api.meta.ownerIds[group.id] === state.meId}
          onClose={() => setSheet(null)}
          onDeleted={() => {
            setSheet(null)
            onBack()
          }}
        />
      )}
    </section>
  )
}

function MembersSheet({
  state,
  group,
  api,
  nameOf,
  onClose,
}: {
  state: AppState
  group: Group
  api: Api
  nameOf: (id: string) => string
  onClose: () => void
}) {
  const [newName, setNewName] = useState('')
  const [copied, setCopied] = useState(false)
  const token = api.meta.inviteTokens[group.id]
  const inviteUrl = token ? `${window.location.origin}${window.location.pathname}?invite=${token}` : ''
  const isOwner = api.meta.ownerIds[group.id] === state.meId
  const inviteText = `Hola! T’he afegit al grup «${group.name}» de Dividia per dividir les despeses a parts iguals. Entra-hi des del teu mòbil: ${inviteUrl}`

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <Sheet title="Convida i membres" onClose={onClose}>
      <div className="form">
        <div className="invite-box">
          <strong>Enllaç d’invitació del grup</strong>
          <p className="muted">
            Un sol enllaç per a tothom: enganxa’l al WhatsApp del grup. Qui l’obri triarà el seu nom
            —o s’hi afegirà— i entrarà des del seu dispositiu, sense compte ni contrasenya.
          </p>
          <div className="invite-row">
            <input readOnly value={inviteUrl} aria-label="Enllaç d’invitació" onFocus={(e) => e.target.select()} />
            <button type="button" className="primary" onClick={() => void copy()}>
              {copied ? 'Copiat ✓' : 'Copia'}
            </button>
          </div>
          <div className="invite-row">
            <a
              className="secondary big invite-share"
              href={`https://wa.me/?text=${encodeURIComponent(inviteText)}`}
              target="_blank"
              rel="noreferrer"
            >
              Comparteix per WhatsApp
            </a>
            {typeof navigator !== 'undefined' && 'share' in navigator && (
              <button
                type="button"
                className="secondary big"
                onClick={() => void navigator.share({ title: `Dividia · ${group.name}`, text: inviteText }).catch(() => undefined)}
              >
                Comparteix…
              </button>
            )}
          </div>
          {isOwner && (
            <button
              type="button"
              className="ghost small"
              onClick={() =>
                void api.run(() => regenerateInvite(group.id), 'Enllaç regenerat: l’antic ja no funciona.')
              }
            >
              Regenera l’enllaç (l’antic deixarà de funcionar)
            </button>
          )}
        </div>

        <h4>Membres</h4>
        <ul className="list">
          {group.memberIds.map((id) => {
            const m = api.meta.members[`${group.id}:${id}`]
            const canRemove = m && !m.isOwner && (isOwner || id === state.meId)
            return (
              <li key={id} className="row">
                <Avatar name={nameOf(id)} color={colorFor(id, group.memberIds)} />
                <div className="row-main">
                  <strong>
                    {nameOf(id)}
                    {state.meId === id ? ' (jo)' : ''}
                  </strong>
                  <small>
                    {m?.isOwner ? 'Ha creat el grup' : m?.claimed ? 'Ja entra amb el seu dispositiu' : 'Encara no ha reclamat el seu nom'}
                  </small>
                </div>
                {canRemove && (
                  <button
                    type="button"
                    className="ghost small"
                    onClick={() => void api.run(() => removeMember(api.meta, group.id, id), 'Membre tret del grup.')}
                  >
                    {id === state.meId ? 'Surt' : 'Treure'}
                  </button>
                )}
              </li>
            )
          })}
        </ul>

        <form
          className="form"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!newName.trim()) return
            const ok = await api.run(() => addMember(group.id, newName.trim()), 'Membre afegit. Quan obri l’enllaç podrà reclamar el seu nom.')
            if (ok) setNewName('')
          }}
        >
          <label>
            Afegeix un membre pel nom
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nom de la persona" />
          </label>
          <button type="submit" className="secondary big" disabled={!newName.trim()}>
            Afegeix membre
          </button>
          <p className="muted">
            Ja pots posar-hi despeses a nom seu encara que no hagi entrat: en obrir l’enllaç triarà
            «Sóc {newName.trim() || '…'}» i tot quedarà al seu nom.
          </p>
        </form>

        <button type="button" className="primary big" onClick={onClose}>
          Fet
        </button>
      </div>
    </Sheet>
  )
}

function EditGroupSheet({
  group,
  api,
  isOwner,
  onClose,
  onDeleted,
}: {
  group: Group
  api: Api
  isOwner: boolean
  onClose: () => void
  onDeleted: () => void
}) {
  const [name, setName] = useState(group.name)
  const [type, setType] = useState<GroupType>(group.type)
  const [date, setDate] = useState(group.date)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await api.run(() => updateGroup({ ...group, name: name.trim() || group.name, type, date }))
    if (ok) onClose()
  }
  return (
    <Sheet title="Edita el grup" onClose={onClose}>
      {!isOwner && <p className="muted">Només qui ha creat el grup en pot canviar les dades o eliminar-lo.</p>}
      <form onSubmit={submit} className="form">
        <label>
          Nom
          <input value={name} onChange={(e) => setName(e.target.value)} required disabled={!isOwner} />
        </label>
        <label>
          Tipus
          <select value={type} onChange={(e) => setType(e.target.value as GroupType)} disabled={!isOwner}>
            {GROUP_TYPES.map((t) => (
              <option key={t} value={t}>
                {GROUP_ICONS[t]} {t}
              </option>
            ))}
          </select>
        </label>
        <label>
          Data
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required disabled={!isOwner} />
        </label>
        {isOwner && (
          <button type="submit" className="primary big">
            Desa
          </button>
        )}
      </form>
      <div className="form delete-zone">
        {confirmingDelete ? (
          <>
            <p className="muted">
              Segur que vols eliminar el grup «{group.name}»? S’esborraran també totes les seves despeses i
              liquidacions per a tothom. Aquesta acció no es pot desfer.
            </p>
            <button
              type="button"
              className="danger big"
              onClick={async () => {
                const ok = await api.run(() => deleteGroup(group.id), 'Grup eliminat.')
                if (ok) onDeleted()
              }}
            >
              Sí, elimina el grup
            </button>
            <button type="button" className="secondary big" onClick={() => setConfirmingDelete(false)}>
              Cancel·la
            </button>
          </>
        ) : isOwner ? (
          <button type="button" className="danger big" onClick={() => setConfirmingDelete(true)}>
            Elimina el grup
          </button>
        ) : null}
      </div>
    </Sheet>
  )
}

function ExpenseSheet({
  state,
  group,
  expense,
  api,
  nameOf,
  onClose,
}: {
  state: AppState
  group: Group
  expense: Expense | null
  api: Api
  nameOf: (id: string) => string
  onClose: () => void
}) {
  const [description, setDescription] = useState(expense?.description ?? '')
  const [amount, setAmount] = useState(expense ? (expense.amountCents / 100).toFixed(2).replace('.', ',') : '')
  const [date, setDate] = useState(expense?.date ?? today())
  const [payerId, setPayerId] = useState(expense?.payerId ?? state.meId ?? group.memberIds[0] ?? '')
  const [sharerIds, setSharerIds] = useState<string[]>(expense?.sharerIds ?? [...group.memberIds])
  const [category, setCategory] = useState<Category>(expense?.category ?? 'Altre')
  const [pickingCategory, setPickingCategory] = useState(false)
  const [pickingPayer, setPickingPayer] = useState(false)

  const toggleSharer = (id: string) =>
    setSharerIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const cents = Math.round(parseFloat(amount.replace(',', '.')) * 100)
    if (!description.trim() || !Number.isFinite(cents) || cents <= 0 || sharerIds.length === 0) return
    const data: Expense = {
      id: expense?.id ?? '',
      groupId: group.id,
      description: description.trim(),
      amountCents: cents,
      date,
      payerId,
      sharerIds,
      category,
    }
    const ok = await api.run(() => saveExpense(api.meta, data, !expense), expense ? 'Despesa desada.' : 'Despesa afegida.')
    if (ok) onClose()
  }

  if (pickingPayer) {
    return (
      <Sheet title="Qui paga" onClose={() => setPickingPayer(false)}>
        <ul className="list">
          {group.memberIds.map((id) => (
            <li key={id}>
              <button
                type="button"
                className={`row clickable ${id === payerId ? 'selected' : ''}`}
                onClick={() => {
                  setPayerId(id)
                  setPickingPayer(false)
                }}
              >
                <Avatar name={nameOf(id)} color={colorFor(id, group.memberIds)} />
                <span className="row-main">
                  <strong>
                    {nameOf(id)}
                    {state.meId === id ? ' (jo)' : ''}
                  </strong>
                </span>
                {id === payerId && <span aria-hidden="true">✓</span>}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    )
  }

  if (pickingCategory) {
    return (
      <Sheet title="Tipus de despesa" onClose={() => setPickingCategory(false)}>
        <ul className="list">
          {CATEGORIES.map((c) => (
            <li key={c}>
              <button
                type="button"
                className={`row clickable ${c === category ? 'selected' : ''}`}
                onClick={() => {
                  setCategory(c)
                  setPickingCategory(false)
                }}
              >
                <span className="category-badge">
                  <Icon d={CATEGORY_ICONS[c]} size={20} />
                </span>
                <span className="row-main">
                  <strong>{c}</strong>
                </span>
                {c === category && <span aria-hidden="true">✓</span>}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    )
  }

  return (
    <Sheet title={expense ? 'Edita la despesa' : 'Afegir despesa'} onClose={onClose}>
      <form onSubmit={submit} className="form">
        <div className="description-row">
          <button
            type="button"
            className="category-field"
            onClick={() => setPickingCategory(true)}
            aria-label={`Tipus de despesa: ${category}`}
            title={category}
          >
            <Icon d={CATEGORY_ICONS[category]} size={24} />
          </button>
          <label className="grow">
            Descripció
            <input value={description} onChange={(e) => setDescription(e.target.value)} required autoFocus placeholder="Ex.: Dinar a Beceite" />
          </label>
        </div>
        <div className="two-cols">
          <label>
            Import (€)
            <input value={amount} onChange={(e) => setAmount(e.target.value)} required inputMode="decimal" placeholder="0,00" />
          </label>
          <label>
            Data
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </label>
        </div>
        <div className="field">
          <span className="field-label">Qui paga</span>
          <button type="button" className="picker-field" onClick={() => setPickingPayer(true)} aria-label={`Qui paga: ${nameOf(payerId)}`}>
            <Avatar name={nameOf(payerId)} color={colorFor(payerId, group.memberIds)} />
            <span className="picker-name">
              {nameOf(payerId)}
              {state.meId === payerId ? ' (jo)' : ''}
            </span>
            <span className="picker-chevron" aria-hidden="true">›</span>
          </button>
        </div>
        <fieldset>
          <legend>Comparteixen a parts iguals</legend>
          {group.memberIds.map((id) => (
            <label key={id} className="check-row">
              <input type="checkbox" checked={sharerIds.includes(id)} onChange={() => toggleSharer(id)} />
              {nameOf(id)}
            </label>
          ))}
        </fieldset>
        <button type="submit" className="primary big">
          {expense ? 'Desa la despesa' : 'Afegeix la despesa'}
        </button>
        {expense && (
          <button
            type="button"
            className="danger big"
            onClick={async () => {
              const ok = await api.run(() => deleteExpense(expense.id), 'Despesa eliminada.')
              if (ok) onClose()
            }}
          >
            Elimina la despesa
          </button>
        )}
      </form>
    </Sheet>
  )
}

function Summary({
  state,
  group,
  nameOf,
  onClose,
}: {
  state: AppState
  group: Group
  nameOf: (id: string) => string
  onClose: () => void
}) {
  const expenses = state.expenses.filter((e) => e.groupId === group.id)
  const nets = groupNets(state, group)
  const total = groupTotal(state, group.id)

  const paidBy = (id: string) => expenses.filter((e) => e.payerId === id).reduce((s, e) => s + e.amountCents, 0)
  const owedBy = (id: string) => expenses.reduce((s, e) => s + (sharesOf(e).get(id) ?? 0), 0)

  const days = [...new Set(expenses.map((e) => e.date))].sort()
  const dayTotal = (day: string) => expenses.filter((e) => e.date === day).reduce((s, e) => s + e.amountCents, 0)
  const maxDay = Math.max(1, ...days.map(dayTotal))
  const maxPaid = Math.max(1, ...group.memberIds.map(paidBy))

  const byCategory = CATEGORIES.map((c) => ({
    category: c,
    cents: expenses.filter((e) => e.category === c).reduce((s, e) => s + e.amountCents, 0),
    count: expenses.filter((e) => e.category === c).length,
  })).filter((x) => x.count > 0)

  return (
    <div className="summary">
      <div className="section-head">
        <h3>Resum i gràfiques</h3>
        <button type="button" className="ghost" onClick={onClose}>
          Tanca
        </button>
      </div>

      <h4>Resum per membre</h4>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Membre</th>
              <th>Ha pagat</th>
              <th>Li toca</th>
              <th>Diferència</th>
            </tr>
          </thead>
          <tbody>
            {group.memberIds.map((id) => (
              <tr key={id}>
                <td>{nameOf(id)}</td>
                <td>{fmtEUR(paidBy(id))}</td>
                <td>{fmtEUR(owedBy(id))}</td>
                <td className={(nets.get(id) ?? 0) >= 0 ? 'positive' : 'negative'}>{fmtEUR(nets.get(id) ?? 0)}</td>
              </tr>
            ))}
            <tr className="total-row">
              <td>Total</td>
              <td>{fmtEUR(total)}</td>
              <td>{fmtEUR(total)}</td>
              <td>{fmtEUR(0)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h4>Gràfiques de despeses</h4>
      <p className="muted">Per dia, una sèrie per persona (el que ha pagat cadascú):</p>
      <div className="legend">
        {group.memberIds.map((id) => (
          <span key={id}>
            <i style={{ background: colorFor(id, group.memberIds) }} /> {nameOf(id)}
          </span>
        ))}
      </div>
      {days.length === 0 ? (
        <p className="muted">Sense despeses encara.</p>
      ) : (
        <div className="day-chart">
          {days.map((day) => (
            <div key={day} className="day-col">
              <small>{fmtEUR(dayTotal(day))}</small>
              <div className="day-bar" style={{ height: `${Math.max(6, (dayTotal(day) / maxDay) * 140)}px` }}>
                {group.memberIds.map((id) => {
                  const cents = expenses
                    .filter((e) => e.date === day && e.payerId === id)
                    .reduce((s, e) => s + e.amountCents, 0)
                  if (cents === 0) return null
                  return (
                    <div
                      key={id}
                      className="day-segment"
                      style={{ background: colorFor(id, group.memberIds), flexGrow: cents }}
                      title={`${nameOf(id)}: ${fmtEUR(cents)}`}
                    />
                  )
                })}
              </div>
              <small>{fmtDate(day)}</small>
            </div>
          ))}
        </div>
      )}

      <p className="muted">Per persona, total pagat:</p>
      <div className="person-chart">
        {group.memberIds.map((id) => (
          <div key={id} className="person-row">
            <span>{nameOf(id)}</span>
            <div className="person-track">
              <div
                className="person-fill"
                style={{ width: `${(paidBy(id) / maxPaid) * 100}%`, background: colorFor(id, group.memberIds) }}
              />
            </div>
            <strong>{fmtEUR(paidBy(id))}</strong>
          </div>
        ))}
      </div>

      <h4>Per tipus de despesa</h4>
      {byCategory.length === 0 ? (
        <p className="muted">Sense despeses encara.</p>
      ) : (
        <ul className="list">
          {byCategory.map(({ category, cents, count }) => (
            <li key={category} className="row">
              <span className="category-badge">
                <Icon d={CATEGORY_ICONS[category]} size={20} />
              </span>
              <div className="row-main">
                <strong>{category}</strong>
                <small>
                  {count} {count === 1 ? 'despesa' : 'despeses'} · {total ? Math.round((cents / total) * 100) : 0}%
                </small>
              </div>
              <span className="amount">{fmtEUR(cents)}</span>
            </li>
          ))}
        </ul>
      )}

      <button type="button" className="secondary big" onClick={onClose}>
        Amaga el resum i les gràfiques
      </button>
    </div>
  )
}
