// Diagnóstico interno sob demanda. Nunca chamado na inicialização ou no health.
export async function storageStatus(env) {
  if (env.REMOTE_STORAGE_ENABLED !== 'true') return 'disabled'
  try {
    if (!env.BOOKS_BUCKET) return 'unavailable'
    // Um objeto ausente também confirma que o bucket respondeu.
    await env.BOOKS_BUCKET.head('_status')
    return 'available'
  } catch {
    return 'unavailable'
  }
}

function identifier(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) {
    throw new TypeError('Identificador inválido')
  }
  return value
}

export function bookKeys(userId, bookId, format) {
  if (!['pdf', 'epub'].includes(format)) throw new TypeError('Formato inválido')
  const prefix = 'users/' + identifier(userId) + '/books/' + identifier(bookId) + '/'
  return {
    original: prefix + 'original.' + format,
    cover: prefix + 'cover.webp',
    content: prefix + 'content.json',
    images: prefix + 'images/',
  }
}
