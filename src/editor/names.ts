export function nameProblem(name: string): string | null {
  if (!name) return 'Give it a name.'
  if (/[\\/<>:"|?*]/.test(name) || name.startsWith('.')) return 'A name cannot start with a dot or contain \\ / < > : " | ? *'
  return null
}
