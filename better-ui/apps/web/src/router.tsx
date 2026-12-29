import {
  createHashHistory,
  createMemoryHistory,
  createRouter as createTanStackRouter,
} from '@tanstack/react-router'
import { routeTree } from './routeTree.gen'

export function getRouter() {
  const history =
    typeof window !== 'undefined'
      ? createHashHistory()
      : createMemoryHistory({ initialEntries: ['/'] })
  // Use relative hash hrefs on both server prerender and client so the
  // published shell hydrates without a mismatch and links stay inside the
  // Freenet sandboxed iframe (?__sandbox=1 is preserved).
  history.createHref = (path: string) => `#${path}`
  const router = createTanStackRouter({
    routeTree,
    history,
    scrollRestoration: true,
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
  })

  if (typeof window !== 'undefined') {
    const markInternalLinks = () => {
      document
        .querySelectorAll<HTMLAnchorElement>('a[href^="#"]')
        .forEach((anchor) => {
          if (anchor.getAttribute('data-freenet-no-intercept') !== 'true') {
            anchor.setAttribute('data-freenet-no-intercept', 'true')
          }
        })
    }
    markInternalLinks()
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (!(node instanceof Element)) continue
          if (
            node instanceof HTMLAnchorElement &&
            node.getAttribute('href')?.startsWith('#')
          ) {
            node.setAttribute('data-freenet-no-intercept', 'true')
          }
          node
            .querySelectorAll<HTMLAnchorElement>('a[href^="#"]')
            .forEach((anchor) =>
              anchor.setAttribute('data-freenet-no-intercept', 'true'),
            )
        }
      }
    })
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    })
    router.subscribe('onResolved', () => {
      markInternalLinks()
      const hash = window.location.hash
      if (hash && window.parent !== window) {
        window.parent.postMessage(
          { __freenet_shell__: true, type: 'hash', hash },
          '*',
        )
      }
    })
  }

  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
