const isEditor = new URLSearchParams(window.location.search).get('editor') === '1'

if (isEditor) {
  import('./editor.js').then(({ initSlideEditor }) => {
    initSlideEditor()
  })
} else {
  import('./main.js')
}
