import { useState, useEffect } from 'react'
import Library from './Library'
import Reader from './Reader'
import { account, syncNow } from './sync'

export default function App() {
  const [book, setBook] = useState(null)
  useEffect(()=>{
    function check() {
      if (book?.owner && book.owner !== account()) setBook(null)
    }
    window.addEventListener('lume-catalog',check)
    return ()=>window.removeEventListener('lume-catalog',check)
  },[book])
  return book ? <Reader book={book} onClose={() => {
    setBook(null)
    if (account()) queueMicrotask(syncNow)
  }} /> : <Library onOpen={setBook} />
}
