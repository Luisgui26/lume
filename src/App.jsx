import { useState } from 'react'
import Library from './Library'
import Reader from './Reader'

export default function App() {
  const [book, setBook] = useState(null)
  return book ? <Reader book={book} onClose={() => setBook(null)} /> : <Library onOpen={setBook} />
}
