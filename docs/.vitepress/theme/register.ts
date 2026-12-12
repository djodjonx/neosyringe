/** What `app.component` needs: the Vue app, without importing Vue here. */
export interface ComponentHost {
  component(name: string, definition: unknown): unknown
}

/**
 * Registers each module of an `import.meta.glob('./components/*.vue', { eager: true })` under its file name
 * (`./components/BarCard.vue` is `BarCard`). A module without a default export is skipped.
 * A name the theme registers again replaces the one before it: `Mermaid.vue` replaces the plugin's component.
 */
export function registerComponents(app: ComponentHost, modules: Record<string, unknown>): void {
  for (const [file, module] of Object.entries(modules)) {
    const definition = (module as { default?: unknown }).default
    if (definition === undefined) continue
    const name = file.slice(file.lastIndexOf('/') + 1).replace(/\.vue$/, '')
    app.component(name, definition)
  }
}
