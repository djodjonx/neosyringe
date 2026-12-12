import { onBeforeUnmount, ref } from 'vue'

/** A copy button: `copy(text)` writes to the clipboard, `done` stays true for 1.6 s (the check icon of DESIGN.md). */
export function useCopy() {
  const done = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  async function copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      return
    }
    done.value = true
    clearTimeout(timer)
    timer = setTimeout(() => (done.value = false), 1600)
  }
  onBeforeUnmount(() => clearTimeout(timer))
  return { done, copy }
}
