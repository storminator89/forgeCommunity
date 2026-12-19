'use client'

import { useEditor, EditorContent, useEditorState, type Editor as TiptapEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Link from '@tiptap/extension-link'
import Image from '@tiptap/extension-image'
import Underline from '@tiptap/extension-underline'
import { useEffect, useCallback, useRef, useState } from 'react'
import { Toggle } from "@/components/ui/toggle"
import {
  Bold,
  Italic,
  Underline as UnderlineIcon,
  Strikethrough,
  List,
  ListOrdered,
  Quote,
  Heading2,
  Undo,
  Redo,
  Code,
  Link as LinkIcon,
  Image as ImageIcon,
} from 'lucide-react'

interface EditorProps {
  content: string | null | undefined
  onChange: (content: string) => void
  placeholder?: string
  className?: string
  readOnly?: boolean
  // Opt in to root document edits only, excluding controlled/config updates.
  rootDocumentChangesOnly?: boolean
  uploadImage?: (file: File) => Promise<string>
  uploadLabel?: string
}

const MenuBar = ({ editor, uploadImage, uploadLabel }: { editor: TiptapEditor | null; uploadLabel: string; uploadImage?: (file: File) => Promise<string> }) => {
  // Tiptap transactions do not re-render useEditor by default. Subscribe to
  // selection/stored marks too, which can change without a content update.
  const toolbarState = useEditorState({
    editor,
    selector: ({ editor }) => editor ? {
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      underline: editor.isActive('underline'),
      strike: editor.isActive('strike'),
      heading: editor.isActive('heading', { level: 2 }),
      bulletList: editor.isActive('bulletList'),
      orderedList: editor.isActive('orderedList'),
      blockquote: editor.isActive('blockquote'),
      code: editor.isActive('code'),
      link: editor.isActive('link'),
      canUndo: editor.can().undo(),
      canRedo: editor.can().redo(),
    } : null,
  })
  const uploadInput = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const setLink = useCallback(() => {
    if (!editor) return;
    const previousUrl = editor.getAttributes('link').href
    const url = window.prompt('URL', previousUrl)

    if (url === null) {
      return
    }

    if (url === '') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run()
      return
    }

    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run()
  }, [editor])

  const addImage = useCallback(() => {
    if (!editor) return;
    const url = window.prompt('Bild URL')

    if (url) {
      editor.chain().focus().setImage({ src: url }).run()
    }
  }, [editor])

  const upload = async (file: File | undefined) => {
    if (!file || !uploadImage || !editor || uploading) return
    setUploading(true)
    setUploadError(null)
    try {
      const url = await uploadImage(file)
      if (!editor.isDestroyed) editor.chain().focus().setImage({ src: url, alt: '' }).run()
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'Das Bild konnte nicht hochgeladen werden.')
    } finally {
      setUploading(false)
      if (uploadInput.current) uploadInput.current.value = ''
    }
  }

  if (!editor || !toolbarState) {
    return null
  }

  return (
    <div className="fc-editor-toolbar">
      <Toggle aria-label="Fett"
        size="sm"
        pressed={toolbarState.bold}
        onPressedChange={() => editor.chain().focus().toggleBold().run()}
        data-testid="toggle-button"
      >
        <Bold className="h-4 w-4" data-testid="bold-icon" />
      </Toggle>
      <Toggle aria-label="Kursiv"
        size="sm"
        pressed={toolbarState.italic}
        onPressedChange={() => editor.chain().focus().toggleItalic().run()}
        data-testid="toggle-button"
      >
        <Italic className="h-4 w-4" data-testid="italic-icon" />
      </Toggle>
      <Toggle aria-label="Unterstrichen"
        size="sm"
        pressed={toolbarState.underline}
        onPressedChange={() => editor.chain().focus().toggleUnderline().run()}
        data-testid="toggle-button"
      >
        <UnderlineIcon className="h-4 w-4" data-testid="underline-icon" />
      </Toggle>
      <Toggle aria-label="Durchgestrichen"
        size="sm"
        pressed={toolbarState.strike}
        onPressedChange={() => editor.chain().focus().toggleStrike().run()}
        data-testid="toggle-button"
      >
        <Strikethrough className="h-4 w-4" data-testid="strikethrough-icon" />
      </Toggle>
      <Toggle aria-label="Überschrift"
        size="sm"
        pressed={toolbarState.heading}
        onPressedChange={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        data-testid="toggle-button"
      >
        <Heading2 className="h-4 w-4" data-testid="heading-icon" />
      </Toggle>
      <Toggle aria-label="Aufzählung"
        size="sm"
        pressed={toolbarState.bulletList}
        onPressedChange={() => editor.chain().focus().toggleBulletList().run()}
        data-testid="toggle-button"
      >
        <List className="h-4 w-4" data-testid="bullet-list-icon" />
      </Toggle>
      <Toggle aria-label="Nummerierte Liste"
        size="sm"
        pressed={toolbarState.orderedList}
        onPressedChange={() => editor.chain().focus().toggleOrderedList().run()}
        data-testid="toggle-button"
      >
        <ListOrdered className="h-4 w-4" data-testid="ordered-list-icon" />
      </Toggle>
      <Toggle aria-label="Zitat"
        size="sm"
        pressed={toolbarState.blockquote}
        onPressedChange={() => editor.chain().focus().toggleBlockquote().run()}
        data-testid="toggle-button"
      >
        <Quote className="h-4 w-4" data-testid="quote-icon" />
      </Toggle>
      <Toggle aria-label="Code"
        size="sm"
        pressed={toolbarState.code}
        onPressedChange={() => editor.chain().focus().toggleCode().run()}
        data-testid="toggle-button"
      >
        <Code className="h-4 w-4" data-testid="code-icon" />
      </Toggle>
      <Toggle aria-label="Link einfügen"
        size="sm"
        pressed={toolbarState.link}
        onPressedChange={setLink}
        data-testid="toggle-button"
      >
        <LinkIcon className="h-4 w-4" data-testid="link-icon" />
      </Toggle>
      <Toggle aria-label="Bild einfügen"
        size="sm"
        onPressedChange={addImage}
        data-testid="toggle-button"
      >
        <ImageIcon className="h-4 w-4" data-testid="image-icon" />
      </Toggle>
      {uploadImage && <><input ref={uploadInput} type="file" accept="image/jpeg,image/png,image/gif,image/webp" className="sr-only" tabIndex={-1} aria-label={uploadLabel} onChange={event => { void upload(event.currentTarget.files?.[0]) }} /><button type="button" disabled={uploading} className="min-h-10 rounded-md px-2 text-sm hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50" onClick={() => uploadInput.current?.click()}>{uploading ? 'Bild wird hochgeladen …' : 'Bild hochladen'}</button></>}
      {uploadError && <span role="alert" className="w-full p-2 text-sm text-destructive">{uploadError}</span>}
      <Toggle aria-label="Rückgängig"
        size="sm"
        onPressedChange={() => editor.chain().focus().undo().run()}
        disabled={!toolbarState.canUndo}
        data-testid="toggle-button"
      >
        <Undo className="h-4 w-4" data-testid="undo-icon" />
      </Toggle>
      <Toggle aria-label="Wiederholen"
        size="sm"
        onPressedChange={() => editor.chain().focus().redo().run()}
        disabled={!toolbarState.canRedo}
        data-testid="toggle-button"
      >
        <Redo className="h-4 w-4" data-testid="redo-icon" />
      </Toggle>
    </div>
  )
}

export function Editor({
  content,
  onChange,
  placeholder = 'Beginnen Sie hier mit der Eingabe...',
  className = '',
  readOnly = false,
  rootDocumentChangesOnly = false,
  uploadImage,
  uploadLabel = 'Privates Bild auswählen'
}: EditorProps) {
  const [isContentInitialized, setIsContentInitialized] = useState(false)
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        link: false,
        underline: false,
        heading: {
          levels: [1, 2, 3],
        },
      }),
      Link.configure({
        openOnClick: false,
        HTMLAttributes: {
          class: 'text-primary underline cursor-pointer',
        },
      }),
      Image.configure({
        HTMLAttributes: {
          class: 'max-w-full h-auto rounded-md',
        },
      }),
      Underline,
    ],
    content: content || '',
    // Opt-in editors stay locked until controlled content has synchronized.
    editable: rootDocumentChangesOnly ? false : !readOnly,
    editorProps: {
      attributes: {
        class: 'min-h-[150px] w-full rounded-md bg-card px-4 py-4 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-hidden disabled:cursor-not-allowed disabled:opacity-50 prose prose-sm dark:prose-invert max-w-none',
        'data-testid': 'editor-content',
        role: 'textbox',
        'aria-label': 'Text bearbeiten',
        'aria-multiline': 'true',
      },
    },
    onUpdate: ({ editor, transaction }) => {
      // A focus/selection root may have an appended TrailingNode doc change.
      if (rootDocumentChangesOnly && !transaction.docChanged) return
      onChange(editor.getHTML())
    },
  })

  useEffect(() => {
    if (editor && content !== editor.getHTML()) {
      if (rootDocumentChangesOnly) {
        editor.commands.setContent(content || '', { emitUpdate: false })
      } else {
        editor.commands.setContent(content || '')
      }
    }
  }, [content, editor, rootDocumentChangesOnly])

  useEffect(() => {
    if (editor) {
      if (rootDocumentChangesOnly) {
        editor.setEditable(!readOnly, false)
        setIsContentInitialized(true)
      } else {
        editor.setEditable(!readOnly)
      }
    }
  }, [readOnly, editor, rootDocumentChangesOnly])

  return (
    <div className={`fc-editor-shell w-full ${className}`} inert={rootDocumentChangesOnly ? readOnly || !isContentInitialized : undefined}>
      {!readOnly && (!rootDocumentChangesOnly || isContentInitialized) && <MenuBar editor={editor} uploadImage={uploadImage} uploadLabel={uploadLabel} />}
      <EditorContent editor={editor} />
    </div>
  )
}

