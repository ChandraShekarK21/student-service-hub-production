import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cpSync } from 'node:fs'
import { resolve } from 'node:path'

const adminRouteEntry = {
  name: 'admin-route-entry',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.url) {
        const [pathname, query] = req.url.split('?')
        if (pathname === '/admin' || pathname.startsWith('/admin/')) {
          req.url = `/admin-index.html${query ? `?${query}` : ''}`
        }
      }
      next()
    })
  },
}

const copyStudentScripts = {
  name: 'copy-student-scripts',
  closeBundle() {
    cpSync(resolve('js'), resolve('dist/js'), {
      recursive: true
    })
  },
}

export default defineConfig({
  plugins: [react(), adminRouteEntry, copyStudentScripts],
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        admin: 'admin-index.html',
      },
    },
  },
})

/*import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const adminRouteEntry = {
  name: 'admin-route-entry',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.url) {
        const [pathname, query] = req.url.split('?')
        if (pathname === '/admin' || pathname.startsWith('/admin/')) {
          req.url = `/admin-index.html${query ? `?${query}` : ''}`
        }
      }
      next()
    })
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), adminRouteEntry],
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        admin: 'admin-index.html',
      },
    },
  },
})
*/