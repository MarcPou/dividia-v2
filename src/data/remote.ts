import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import type { AppState, Category, Expense, Group, GroupType } from './types'

/**
 * Capa de dades de la v2: Supabase.
 * Identitat: sessió anònima per dispositiu (cada persona és «jo» al seu
 * mòbil), amb opció de desar el compte amb correu (enllaç màgic).
 * Els «amics» es deriven dels membres dels grups compartits.
 */

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

export const supabase: SupabaseClient | null =
  SUPABASE_URL && SUPABASE_KEY ? createClient(SUPABASE_URL, SUPABASE_KEY) : null

export interface MemberMeta {
  memberId: string
  claimed: boolean
  isOwner: boolean
}

export interface Meta {
  myName: string
  email: string | null
  isAnonymous: boolean
  /** token d'invitació per grup (visible només per als membres, via RLS) */
  inviteTokens: Record<string, string>
  ownerIds: Record<string, string>
  /** clau `${groupId}:${personId}` → fila de membre */
  members: Record<string, MemberMeta>
}

export const emptyMeta: Meta = {
  myName: '',
  email: null,
  isAnonymous: true,
  inviteTokens: {},
  ownerIds: {},
  members: {},
}

export interface Loaded {
  state: AppState
  meta: Meta
}

function client(): SupabaseClient {
  if (!supabase) throw new Error('Falta la configuració de Supabase (VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY).')
  return supabase
}

function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message)
}

/** Sessió existent o entrada anònima nova en aquest dispositiu. */
export async function ensureSession(): Promise<User> {
  const sb = client()
  const { data } = await sb.auth.getSession()
  if (data.session?.user) return data.session.user
  const { data: anon, error } = await sb.auth.signInAnonymously()
  if (error) {
    throw new Error(
      'No s’ha pogut entrar com a convidat. Si ets l’administrador, activa ' +
        'Authentication → Sign In / Providers → Anonymous sign-ins a Supabase. (' +
        error.message +
        ')',
    )
  }
  if (!anon.user) throw new Error('No s’ha pogut crear la sessió de convidat.')
  return anon.user
}

interface GroupRow {
  id: string
  name: string
  type: GroupType
  date: string
  owner_id: string
  invite_token: string
}
interface MemberRow {
  id: string
  group_id: string
  user_id: string | null
  display_name: string
  role: 'owner' | 'member'
}
interface ExpenseRow {
  id: string
  group_id: string
  description: string
  amount_cents: number
  date: string
  category: Category
  payer_member_id: string
}
interface SharerRow {
  expense_id: string
  member_id: string
}
interface SettlementRow {
  id: string
  group_id: string
  from_member_id: string
  to_member_id: string
  amount_cents: number
  paid_at: string
}

/** Clau de persona: l'usuari si ha reclamat el membre; si no, la fila. */
const personKey = (m: MemberRow): string => m.user_id ?? m.id

export async function loadAll(): Promise<Loaded> {
  const sb = client()
  const user = await ensureSession()

  const [profileRes, groupsRes, membersRes, expensesRes, sharersRes, settlementsRes] =
    await Promise.all([
      sb.from('profiles').select('display_name').eq('id', user.id).maybeSingle(),
      sb.from('groups').select('id,name,type,date,owner_id,invite_token').order('created_at'),
      sb.from('group_members').select('id,group_id,user_id,display_name,role').order('created_at'),
      sb.from('expenses').select('id,group_id,description,amount_cents,date,category,payer_member_id'),
      sb.from('expense_sharers').select('expense_id,member_id'),
      sb.from('settlements').select('id,group_id,from_member_id,to_member_id,amount_cents,paid_at'),
    ])
  fail(profileRes.error)
  fail(groupsRes.error)
  fail(membersRes.error)
  fail(expensesRes.error)
  fail(sharersRes.error)
  fail(settlementsRes.error)

  const groupRows = (groupsRes.data ?? []) as GroupRow[]
  const memberRows = (membersRes.data ?? []) as MemberRow[]
  const expenseRows = (expensesRes.data ?? []) as ExpenseRow[]
  const sharerRows = (sharersRes.data ?? []) as SharerRow[]
  const settlementRows = (settlementsRes.data ?? []) as SettlementRow[]

  const personOfMember = new Map(memberRows.map((m) => [m.id, personKey(m)]))

  const meta: Meta = {
    myName: (profileRes.data?.display_name as string | undefined) ?? '',
    email: user.email ?? null,
    isAnonymous: Boolean(user.is_anonymous),
    inviteTokens: Object.fromEntries(groupRows.map((g) => [g.id, g.invite_token])),
    ownerIds: Object.fromEntries(groupRows.map((g) => [g.id, g.owner_id])),
    members: Object.fromEntries(
      memberRows.map((m) => [
        `${m.group_id}:${personKey(m)}`,
        { memberId: m.id, claimed: m.user_id !== null, isOwner: m.role === 'owner' },
      ]),
    ),
  }

  // Amics derivats: jo + totes les persones dels meus grups.
  const friendsById = new Map<string, { id: string; name: string }>()
  if (meta.myName) friendsById.set(user.id, { id: user.id, name: meta.myName })
  for (const m of memberRows) {
    const key = personKey(m)
    if (!friendsById.has(key)) friendsById.set(key, { id: key, name: m.display_name })
  }
  if (!friendsById.has(user.id)) {
    friendsById.set(user.id, { id: user.id, name: meta.myName || 'Jo' })
  }

  const groups: Group[] = groupRows.map((g) => ({
    id: g.id,
    name: g.name,
    type: g.type,
    date: g.date,
    memberIds: memberRows.filter((m) => m.group_id === g.id).map(personKey),
  }))

  const sharersByExpense = new Map<string, string[]>()
  for (const s of sharerRows) {
    const person = personOfMember.get(s.member_id)
    if (!person) continue
    const list = sharersByExpense.get(s.expense_id) ?? []
    list.push(person)
    sharersByExpense.set(s.expense_id, list)
  }

  const expenses: Expense[] = expenseRows
    .filter((e) => personOfMember.has(e.payer_member_id))
    .map((e) => ({
      id: e.id,
      groupId: e.group_id,
      description: e.description,
      amountCents: e.amount_cents,
      date: e.date,
      payerId: personOfMember.get(e.payer_member_id)!,
      sharerIds: sharersByExpense.get(e.id) ?? [],
      category: e.category,
    }))

  const settlements = settlementRows
    .filter((s) => personOfMember.has(s.from_member_id) && personOfMember.has(s.to_member_id))
    .map((s) => ({
      id: s.id,
      groupId: s.group_id,
      fromId: personOfMember.get(s.from_member_id)!,
      toId: personOfMember.get(s.to_member_id)!,
      amountCents: s.amount_cents,
      paidAt: s.paid_at,
    }))

  return {
    state: {
      friends: [...friendsById.values()],
      groups,
      expenses,
      settlements,
      meId: user.id,
    },
    meta,
  }
}

const memberIdOf = (meta: Meta, groupId: string, personId: string): string => {
  const found = meta.members[`${groupId}:${personId}`]
  if (!found) throw new Error('Aquesta persona no és membre del grup.')
  return found.memberId
}

// ------------------------------------------------------------- mutacions
export async function createGroup(name: string, type: GroupType, date: string, myName: string): Promise<string> {
  const { data, error } = await client().rpc('create_group', {
    p_name: name,
    p_type: type,
    p_date: date,
    p_my_name: myName,
  })
  fail(error)
  return data as string
}

export async function updateGroup(group: Group): Promise<void> {
  const { error } = await client()
    .from('groups')
    .update({ name: group.name, type: group.type, date: group.date })
    .eq('id', group.id)
  fail(error)
}

export async function deleteGroup(groupId: string): Promise<void> {
  const { error } = await client().from('groups').delete().eq('id', groupId)
  fail(error)
}

export async function addMember(groupId: string, name: string): Promise<void> {
  const { error } = await client().rpc('add_member', { p_group_id: groupId, p_name: name })
  fail(error)
}

export async function removeMember(meta: Meta, groupId: string, personId: string): Promise<void> {
  const { error } = await client().rpc('remove_member', {
    p_group_id: groupId,
    p_member_id: memberIdOf(meta, groupId, personId),
  })
  fail(error)
}

export async function renameMember(meta: Meta, groupId: string, personId: string, name: string): Promise<void> {
  const { error } = await client().rpc('rename_member', {
    p_member_id: memberIdOf(meta, groupId, personId),
    p_name: name,
  })
  fail(error)
}

export async function renameMe(name: string): Promise<void> {
  const { error } = await client().rpc('rename_me', { p_name: name })
  fail(error)
}

export async function regenerateInvite(groupId: string): Promise<void> {
  const { error } = await client().rpc('regenerate_invite', { p_group_id: groupId })
  fail(error)
}

export async function saveExpense(meta: Meta, expense: Expense, isNew: boolean): Promise<void> {
  const { error } = await client().rpc('save_expense', {
    p_expense_id: isNew ? null : expense.id,
    p_group_id: expense.groupId,
    p_description: expense.description,
    p_amount_cents: expense.amountCents,
    p_date: expense.date,
    p_category: expense.category,
    p_payer_member_id: memberIdOf(meta, expense.groupId, expense.payerId),
    p_sharer_member_ids: expense.sharerIds.map((id) => memberIdOf(meta, expense.groupId, id)),
  })
  fail(error)
}

export async function deleteExpense(expenseId: string): Promise<void> {
  const { error } = await client().from('expenses').delete().eq('id', expenseId)
  fail(error)
}

export async function addSettlement(
  meta: Meta,
  groupId: string,
  fromId: string,
  toId: string,
  amountCents: number,
): Promise<void> {
  const user = await ensureSession()
  const { error } = await client().from('settlements').insert({
    group_id: groupId,
    from_member_id: memberIdOf(meta, groupId, fromId),
    to_member_id: memberIdOf(meta, groupId, toId),
    amount_cents: amountCents,
    created_by: user.id,
  })
  fail(error)
}

export async function deleteSettlement(settlementId: string): Promise<void> {
  const { error } = await client().from('settlements').delete().eq('id', settlementId)
  fail(error)
}

// ------------------------------------------------------------- invitació
export interface InvitePreview {
  group_id: string
  name: string
  type: GroupType
  date: string
  already_member: boolean
  unclaimed: { id: string; name: string }[]
  members: { name: string; claimed: boolean }[]
}

export async function invitePreview(token: string): Promise<InvitePreview> {
  await ensureSession()
  const { data, error } = await client().rpc('get_invite_preview', { p_token: token })
  fail(error)
  return data as InvitePreview
}

export async function joinGroup(
  token: string,
  memberId: string | null,
  newName: string | null,
): Promise<string> {
  await ensureSession()
  const { data, error } = await client().rpc('join_group', {
    p_token: token,
    p_member_id: memberId,
    p_new_name: newName,
  })
  fail(error)
  return data as string
}

// ---------------------------------------------------------------- compte
/** Desa el compte de convidat amb un correu (mateixa identitat). */
export async function linkEmail(email: string): Promise<void> {
  const { error } = await client().auth.updateUser(
    { email },
    { emailRedirectTo: window.location.origin + window.location.pathname },
  )
  fail(error)
}

/** Entra amb enllaç màgic a un compte ja desat (altre dispositiu). */
export async function signInWithEmail(email: string): Promise<void> {
  const { error } = await client().auth.signInWithOtp({
    email,
    options: { emailRedirectTo: window.location.origin + window.location.pathname },
  })
  fail(error)
}

export async function signOut(): Promise<void> {
  const { error } = await client().auth.signOut()
  fail(error)
}

/** Sincronització: temps real + refresc en tornar a la pestanya. */
export function subscribeChanges(onChange: () => void): () => void {
  const sb = client()
  let timer: number | undefined
  const debounced = () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(onChange, 400)
  }
  const channel = sb.channel('dividia-v2-changes')
  for (const table of ['groups', 'group_members', 'expenses', 'expense_sharers', 'settlements']) {
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, debounced)
  }
  channel.subscribe()

  const onVisible = () => {
    if (document.visibilityState === 'visible') debounced()
  }
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('focus', debounced)
  const { data: authSub } = sb.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') debounced()
  })

  return () => {
    window.clearTimeout(timer)
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('focus', debounced)
    authSub.subscription.unsubscribe()
    void sb.removeChannel(channel)
  }
}
