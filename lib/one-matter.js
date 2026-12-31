// One copy of matter.js for the Matter reader (lib/matter-controller.js), which runs in a process of its own.
// Where plugins share a folder with Homebridge (its Docker image and packages), and Homebridge has another version of matter.js than
// this plugin, npm installs this plugin's version twice: beside the plugin, and inside @project-chip/matter.js. The two don't know each
// other, and reading a device fails with "Required dependency Crypto is not available". So every part is taken from beside the plugin.
import { registerHooks } from 'node:module'

export function oneMatter(from = import.meta.url) {
  let main = null // where @matter/main is: its own parts are the right copy
  return registerHooks({
    resolve(specifier, context, next) {
      if (!specifier.startsWith('@matter/')) {
        return next(specifier, context)
      }
      if (/^@matter\/(?:main|nodejs)(?:\/|$)/.test(specifier)) {
        return next(specifier, { ...context, parentURL: from })
      }
      main ??= next('@matter/main', { ...context, parentURL: from }).url
      return next(specifier, { ...context, parentURL: main })
    },
  })
}
