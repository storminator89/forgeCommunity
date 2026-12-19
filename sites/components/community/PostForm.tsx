import { useState } from 'react'
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { normalizeChatImage } from '@/lib/chat-image-normalize'
import { validPoll } from '@/lib/community-interactions'
import { fetchCommunityJson } from '@/lib/community-feed'
import { ChartNoAxesColumn, X, Loader2 } from 'lucide-react'
import { Editor } from "@/components/Editor"
import { PostTopicPicker } from './PostTopicPicker'
import postBodyStyles from './community-post-body.module.css'

interface PostFormProps {
  onSubmit: (title: string, content: string, tags: string[], poll?: string[]) => Promise<void>
  initialTitle?: string
  initialContent?: string
  initialTags?: string[]
  isEditing?: boolean
  isLoading?: boolean
  onCancel?: () => void
}

export function PostForm({
  onSubmit,
  initialTitle = '',
  initialContent = '',
  initialTags = [],
  isEditing = false,
  isLoading = false,
  onCancel
}: PostFormProps) {
  const [title, setTitle] = useState(initialTitle)
  const [content, setContent] = useState(initialContent)
  const [tags, setTags] = useState(initialTags)

  const [poll, setPoll] = useState<string[]>([])
  const [uploading, setUploading] = useState(false)
  const [attempted, setAttempted] = useState(false)
  async function upload(file: File) {
    setUploading(true)
    try {
      const body = new FormData()
      body.append('file', await normalizeChatImage(file))
      const { filePath } = await fetchCommunityJson<{ filePath: string }>('/api/posts/image', { method: 'POST', body })
      return filePath
    } finally { setUploading(false) }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (uploading || isLoading) return
    const options = validPoll(poll)
    setAttempted(true)
    if (poll.length && !options) return
    await onSubmit(title, content, tags, options ?? undefined)
  }

  return (
    <div className="rounded-[14px] border border-input bg-card p-4 sm:p-6">
      <form onSubmit={handleSubmit} className="space-y-6">
        <div>
          <Label htmlFor="title" className="block text-sm font-medium text-foreground">Titel</Label>
          <Input
            id="title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            disabled={isLoading}
            className="mt-2"
          />
        </div>

        <div className={postBodyStyles.editor}>
          <p className="mb-2 text-sm font-medium text-foreground">Inhalt</p>
          <Editor
            uploadImage={upload}
            uploadLabel="Öffentliches Bild auswählen"
            content={content}
            onChange={setContent}
            readOnly={isLoading}
            className="focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2"
          />
        </div>

        {!isEditing && (poll.length === 0
          ? <Button type="button" variant="outline" disabled={isLoading} onClick={() => setPoll(['', ''])}>
              <ChartNoAxesColumn size={18} aria-hidden /> Umfrage hinzufügen
            </Button>
          : <fieldset className="space-y-2" disabled={isLoading}>
            <legend className="mb-1 font-semibold">Antworten zur Umfrage</legend>
            {poll.map((value, i) => <div key={i} className="flex items-center gap-2">
              <Input required maxLength={80} aria-label={'Antwort ' + (i+1)} placeholder={'Antwort ' + (i+1)}
                value={value} onChange={event => setPoll(poll.map((option, j) => i === j ? event.target.value : option))} />
              {poll.length > 2 && <Button type="button" size="icon" variant="ghost" aria-label={'Antwort ' + (i+1) + ' entfernen'}
                onClick={() => setPoll(poll.filter((_, j) => i !== j))}><X size={18} /></Button>}
            </div>)}
            {attempted && !validPoll(poll) && <p role="alert" className="text-sm text-destructive">Gib unterschiedliche Antworten ein.</p>}
            <div className="flex flex-wrap justify-between gap-2">
              {poll.length < 5 && <Button type="button" variant="outline" onClick={() => setPoll([...poll, ''])}>Weitere Antwort</Button>}
              <Button type="button" variant="ghost" onClick={() => { setPoll([]); setAttempted(false) }}>Umfrage entfernen</Button>
            </div>
          </fieldset>)}

        <PostTopicPicker value={tags} onChange={setTags} disabled={isLoading} />

        <div className="flex flex-wrap justify-end gap-2 border-t pt-5">
          {onCancel && (
            <Button
              type="button"
              variant="outline"
              onClick={onCancel}
              disabled={isLoading}
            >
              Abbrechen
            </Button>
          )}
          <Button
            type="submit"
            disabled={isLoading || uploading}
          >
            {isLoading || uploading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Wird verarbeitet…
              </>
            ) : (
              isEditing ? 'Beitrag aktualisieren' : 'Beitrag veröffentlichen'
            )}
          </Button>
        </div>
      </form>
    </div>
  )
}
