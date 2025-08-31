'use client'

import { useRef } from 'react'
import { useRouter } from 'next/navigation'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

const Page = () => {
  const inputRef = useRef<HTMLInputElement>(null)
  const router = useRouter()

  const handleSubmit = () => {
    if (inputRef.current && inputRef.current.value.trim() !== '') {
      const username = inputRef.current.value.trim()
      // Basic username validation
      if (username.length < 2) {
        alert('Username must be at least 2 characters long')
        return
      }
      if (username.length > 20) {
        alert('Username must be less than 20 characters')
        return
      }
      router.push(`/game?username=${encodeURIComponent(username)}`)
    } else {
      alert('Please enter a username')
    }
  }

  return (
    <div className='py-4 px-3 h-full relative'>
      <div className='absolute left-1/2 -translate-x-1/2'>
        <h1 className='font-bold text-4xl text-center uppercase text-white'>
          Guessing Number Game
        </h1>
      </div>

      <div className='h-full flex justify-center items-center'>
        <div className='flex flex-col gap-4 w-1/2'>
          <Input
            ref={inputRef}
            type='text'
            placeholder='Enter your username'
            className='text-white bg-gray-800 border-gray-600 focus:border-indigo-500 focus:ring-indigo-500 placeholder-gray-400'
            maxLength={20}
            onKeyPress={(e) => {
              if (e.key === 'Enter') {
                handleSubmit()
              }
            }}
          />
          <Button
            className='bg-indigo-500 hover:bg-indigo-400 transition-colors font-bold uppercase cursor-pointer'
            onClick={handleSubmit}
          >
            Join
          </Button>
        </div>
      </div>
    </div>
  )
}

export default Page
