import type { AppState, Group } from '../data/types'
import { fmtDate, fmtEUR, groupNets, groupTotal, minimumPayments, sharesOf } from './calc'

const nameOf = (state: AppState, id: string): string =>
  state.friends.find((f) => f.id === id)?.name ?? '—'

export function groupText(state: AppState, group: Group): string {
  const lines: string[] = []
  lines.push(`Dividia · ${group.name}`)
  lines.push(`Total del grup: ${fmtEUR(groupTotal(state, group.id))}`)
  lines.push('')
  lines.push('Qui deu a qui:')
  const payments = minimumPayments(groupNets(state, group))
  if (payments.length === 0) lines.push('  Tot saldat.')
  for (const p of payments)
    lines.push(`  ${nameOf(state, p.fromId)} paga a ${nameOf(state, p.toId)}: ${fmtEUR(p.amountCents)}`)
  lines.push('')
  lines.push('Resum per membre:')
  const nets = groupNets(state, group)
  for (const id of group.memberIds) {
    const paid = state.expenses
      .filter((e) => e.groupId === group.id && e.payerId === id)
      .reduce((s, e) => s + e.amountCents, 0)
    const owed = state.expenses
      .filter((e) => e.groupId === group.id)
      .reduce((s, e) => s + (sharesOf(e).get(id) ?? 0), 0)
    lines.push(
      `  ${nameOf(state, id)}: ha pagat ${fmtEUR(paid)} · li toca ${fmtEUR(owed)} · diferència ${fmtEUR(nets.get(id) ?? 0)}`,
    )
  }
  lines.push('')
  lines.push('Despeses:')
  const expenses = state.expenses
    .filter((e) => e.groupId === group.id)
    .sort((a, b) => a.date.localeCompare(b.date))
  for (const e of expenses)
    lines.push(
      `  ${fmtDate(e.date)} · ${e.description} (${e.category}) · paga ${nameOf(state, e.payerId)} · ${fmtEUR(e.amountCents)}`,
    )
  return lines.join('\n')
}

export function groupCsv(state: AppState, group: Group): string {
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`
  const rows = [['Data', 'Descripció', 'Tipus', 'Qui paga', 'Import (€)', 'Comparteixen'].join(';')]
  const expenses = state.expenses
    .filter((e) => e.groupId === group.id)
    .sort((a, b) => a.date.localeCompare(b.date))
  for (const e of expenses) {
    rows.push(
      [
        e.date,
        esc(e.description),
        esc(e.category),
        esc(nameOf(state, e.payerId)),
        (e.amountCents / 100).toFixed(2).replace('.', ','),
        esc(e.sharerIds.map((id) => nameOf(state, id)).join(', ')),
      ].join(';'),
    )
  }
  return '﻿' + rows.join('\n')
}

export function download(filename: string, content: string, type: string): void {
  const blob = new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
