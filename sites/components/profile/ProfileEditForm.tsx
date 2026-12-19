'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'

interface Details {
  name: string
  title: string | null
  bio: string | null
  contact: string | null
}

type Props = { userId: string; initialData: Details; onUpdate: (details: Details) => void }

export function ProfileEditForm({ userId, initialData, onUpdate }: Props) {
  const [values, setValues] = useState(initialData)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const dirty = (Object.keys(values) as (keyof Details)[]).some(key => (values[key] || '') !== (initialData[key] || ''))

  function field(key: keyof Details) {
    return {
      id: `profile-${key}`,
      value: values[key] || '',
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        setValues({ ...values, [key]: event.target.value })
        setError('')
      },
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || !dirty) return
    const name = values.name.trim()
    if (!name) return setError('Bitte gib einen Namen ein.')
    const contact = values.contact?.trim() || null
    if (contact && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) && !/^\+?[\d ()/-]{8,}$/.test(contact)) {
      return setError('Bitte gib eine E-Mail-Adresse oder Telefonnummer ein.')
    }
    const details = { name, title: values.title?.trim() || null, bio: values.bio?.trim() || null, contact }
    setSaving(true)
    setError('')
    try {
      const result = await fetch(`/api/users/${encodeURIComponent(userId)}/profile`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(details),
      })
      if (!result.ok || (await result.json()).user?.id !== userId) throw new Error()
      setValues(details)
      onUpdate(details)
      toast.success('Profil gespeichert')
    } catch {
      setError('Dein Profil konnte nicht gespeichert werden. Bitte versuche es erneut.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} aria-label="Profildaten">
      <fieldset disabled={saving} className="grid min-w-0 max-w-3xl gap-5 sm:grid-cols-2">
        <div className="min-w-0 space-y-2">
          <Label htmlFor="profile-name">Name</Label>
          <Input {...field('name')} autoComplete="name" required maxLength={120} />
        </div>
        <div className="min-w-0 space-y-2">
          <Label htmlFor="profile-title">Tätigkeit</Label>
          <Input {...field('title')} autoComplete="organization-title" maxLength={500} placeholder="z. B. Illustratorin" />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="profile-bio">Über mich</Label>
          <Textarea {...field('bio')} maxLength={10000} rows={4} placeholder="Woran arbeitest du gerade?" />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="profile-contact">Kontakt für andere Mitglieder (optional)</Label>
          <Input {...field('contact')} maxLength={2048} placeholder="E-Mail-Adresse oder Telefonnummer" autoComplete="off" />
        </div>
        {error && <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p>}
        <div className="flex flex-wrap gap-3 sm:col-span-2">
          <Button type="submit" disabled={!dirty}>{saving ? 'Speichert…' : 'Speichern'}</Button>
          {dirty && <Button variant="ghost" type="button" onClick={() => { setValues(initialData); setError('') }}>Zurücksetzen</Button>}
        </div>
      </fieldset>
    </form>
  )
}
