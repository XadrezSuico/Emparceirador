// Data de hoje no formato das telas (DD/MM/AAAA), para o botão "Hoje".
export function todayBr(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return pad(now.getDate()) + '/' + pad(now.getMonth() + 1) + '/' + now.getFullYear();
}
