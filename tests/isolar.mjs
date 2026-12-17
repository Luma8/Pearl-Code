/**
 * Impede que o teclado e o mouse de quem está usando o computador caiam nas janelas de teste (e que elas
 * roubem o foco). O Playwright não é afetado: ele entrega os eventos direto à página.
 */
export const isolate = (app) =>
  app.evaluate(({ app, BrowserWindow }) => {
    const apply = (win) => {
      win.setFocusable(false)
      win.setIgnoreMouseEvents(true)
      win.blur()
    }
    BrowserWindow.getAllWindows().forEach(apply)
    app.on('browser-window-created', (_event, win) => apply(win))
  })
