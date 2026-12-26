import { useLayoutEffect, useRef, type ReactNode } from "react"
import Icon from "./Icon"

// Keep the dialog in its owning form. Native modality also traps focus,
// restores it on close and supports the phone's system back gesture.
export default function ActionSheet({ id, title, close, children, actions }: {
  id: string
  title: string
  close: () => void
  children: ReactNode
  actions: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return <dialog className="action-sheet" ref={ref} id={id} aria-label={title}
    onCancel={close} onClick={event => { if (event.target === event.currentTarget) close() }}>
    <div className="sheet-title">
      <strong>{title}</strong>
      <button type="button" aria-label="Close" onClick={close}><Icon name="close" size={20}/></button>
    </div>
    <div className="sheet-content">{children}</div>
    <div className="sheet-actions">{actions}</div>
  </dialog>
}
