import { defaults, validate } from '../src/readingSettings.js'

export const hashPattern = /^[a-f0-9]{64}$/
export const fields = Object.entries(defaults).flatMap(([group,settings])=>
  Object.keys(settings).map(name=>group+'.'+name))

function shape(value,names) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key=>names.includes(key))
}

function label(value,max) {
  return typeof value === 'string' && value.trim().length && value.length <= max &&
    !/[\p{Cc}]/u.test(value)
}

export function validValue(key,value) {
  if (typeof key !== 'string' || key.length > 66 || key[1] !== ':') return false
  const name = key.slice(2)
  switch (key[0]) {
    case 's': {
      const [group,field] = name.split('.')
      return fields.includes(name) && validate({[group]:{[field]:value}})[group][field] === value
    }
    case 'r':
      return !!label(name,60) && name === name.trim() && (value === null ||
        (shape(value,Object.keys(defaults)) && fields.every(field=>{
          const [group,id] = field.split('.')
          return shape(value[group],Object.keys(defaults[group])) &&
            validValue('s:'+field,value[group][id])
        })))
    case 'b':
      return hashPattern.test(name) && (value === null ||
        (shape(value,['title','author','format','size','version','imported']) &&
        !!label(value.title,500) && (value.author === null || !!label(value.author,300)) &&
        ['pdf','epub'].includes(value.format) && Number.isSafeInteger(value.size) &&
        value.size > 0 && value.size <= 2**32 && Number.isSafeInteger(value.version) && value.version > 0 &&
        Number.isSafeInteger(value.imported) && value.imported >= 0 && value.imported < 8640000000000000))
    case 'p':
      return hashPattern.test(name) && shape(value,['position','percent','image','version','textHash','length']) &&
        Number.isSafeInteger(value.position) && value.position >= 0 && value.position < value.length &&
        Number.isSafeInteger(value.length) && value.length <= 1000000000 &&
        Number.isFinite(value.percent) && value.percent >= 0 && value.percent <= 100 &&
        (value.image === undefined || (Number.isSafeInteger(value.image) && value.image >= 0 && value.image < 1000000)) &&
        typeof value.textHash === 'string' && hashPattern.test(value.textHash) &&
        Number.isSafeInteger(value.version) && value.version >= 1
    default: return false
  }
}

export function validChange(change) {
  return !!shape(change,['key','op','base','value']) && typeof change.op === 'string' &&
    /^[a-f0-9-]{36}$/.test(change.op) && Number.isSafeInteger(change.base) &&
    change.base >= 0 && validValue(change.key,change.value)
}
