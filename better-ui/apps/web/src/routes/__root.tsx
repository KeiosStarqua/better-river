import {
  HeadContent,
  Outlet,
  Scripts,
  ScriptOnce,
  createRootRoute,
} from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'
import { TanStackDevtools } from '@tanstack/react-devtools'
import { TooltipProvider } from '@better-river/ui/components/tooltip'
import { Toaster } from '@better-river/ui/components/sonner'
import { AppStoreProvider } from '#/lib/store'
import { AppLayout } from '#/components/layout/app-layout'
import { ModalHost } from '#/components/modals/modal-host'
import appCss from '../styles.css?url'

const THEME_INIT_SCRIPT =
  "(function(){try{var stored=null;try{stored=window.localStorage.getItem('theme')}catch(e){}var mode=(stored==='light'||stored==='dark'||stored==='auto')?stored:'auto';var prefersDark=window.matchMedia('(prefers-color-scheme: dark)').matches;var resolved=mode==='auto'?(prefersDark?'dark':'light'):mode;var root=document.documentElement;root.classList.remove('light','dark');root.classList.add(resolved);root.setAttribute('data-theme',resolved);root.setAttribute('data-accent','blue');root.style.colorScheme=resolved;}catch(e){}})();"

// The Freenet shell's sandboxed iframe has an opaque origin, so reading
// sessionStorage throws. TanStack's lazy route loader reads it after a chunk
// fails to load (e.g. a tab left open across a deploy) to reload once; shadow it
// with an in-memory store whose reload guard lives in window.name, the only
// storage that survives a reload without same-origin.
const SESSION_STORAGE_SHIM_SCRIPT =
  "(function(){try{window.sessionStorage;return}catch(e){}try{var m=new Map(),g='tanstack_router_reload:',r=function(k){try{return window.name===k?'1':null}catch(e){return null}};Object.defineProperty(window,'sessionStorage',{configurable:true,value:{getItem:function(k){k=String(k);return k.indexOf(g)===0?r(k):(m.has(k)?m.get(k):null)},setItem:function(k,v){k=String(k);v=String(v);if(k.indexOf(g)===0){try{window.name=k}catch(e){}return}m.set(k,v)},removeItem:function(k){m.delete(String(k))},clear:function(){m.clear()},key:function(i){var a=Array.from(m.keys());return i>=0&&i<a.length?a[i]:null},get length(){return m.size}}})}catch(e){}})();"

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1, viewport-fit=cover',
      },
      { title: 'Better River' },
      {
        name: 'description',
        content:
          'Better River — private, decentralized group chat on Freenet. Rooms, direct messages, and invites without a server.',
      },
      { name: 'application-name', content: 'Better River' },
      { name: 'color-scheme', content: 'light dark' },
      {
        name: 'theme-color',
        content: '#f5f5f7',
        media: '(prefers-color-scheme: light)',
      },
      {
        name: 'theme-color',
        content: '#0a0a0b',
        media: '(prefers-color-scheme: dark)',
      },
    ],
    links: [
      {
        rel: 'icon',
        type: 'image/svg+xml',
        href: `${import.meta.env.BASE_URL}river_logo.svg`,
      },
      {
        rel: 'apple-touch-icon',
        href: `${import.meta.env.BASE_URL}river_logo.svg`,
      },
      { rel: 'stylesheet', href: appCss },
    ],
  }),
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className="light"
      data-accent="blue"
      suppressHydrationWarning
    >
      <head>
        <ScriptOnce>{THEME_INIT_SCRIPT}</ScriptOnce>
        <ScriptOnce>{SESSION_STORAGE_SHIM_SCRIPT}</ScriptOnce>
        <HeadContent />
      </head>
      <body className="font-sans antialiased">
        <AppStoreProvider>
          <TooltipProvider delayDuration={250}>
            <AppLayout>{children ?? <Outlet />}</AppLayout>
            <ModalHost />
            <Toaster position="bottom-right" />
          </TooltipProvider>
        </AppStoreProvider>
        {import.meta.env.DEV && (
          <TanStackDevtools
            config={{ position: 'bottom-right' }}
            plugins={[
              {
                name: 'Tanstack Router',
                render: <TanStackRouterDevtoolsPanel />,
              },
            ]}
          />
        )}
        <Scripts />
      </body>
    </html>
  )
}
