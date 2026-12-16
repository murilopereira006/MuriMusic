import type { SessionManager, SessionState } from '@murimusic/platform';
import type { SessionPort, SessionView } from '@murimusic/ui';

function toView(state: SessionState): SessionView {
  switch (state.status) {
    case 'signed_out':
      return { status: 'signed_out' };
    case 'active':
      return {
        status: 'active',
        username: state.profile.username,
        serverUrl: state.profile.baseUrl,
        offline: state.offline,
        permissions: {
          download: state.capabilities.permissions.download,
          share: state.capabilities.permissions.share,
        },
      };
    case 'reauth_required':
      return {
        status: 'reauth_required',
        username: state.profile.username,
        serverUrl: state.profile.baseUrl,
      };
  }
}

/** Adapts the platform session manager to the narrow port the UI depends on. */
export function createSessionPort(manager: SessionManager): SessionPort {
  let lastState = manager.getState();
  let lastView = toView(lastState);
  return {
    getView() {
      const state = manager.getState();
      if (state !== lastState) {
        lastState = state;
        lastView = toView(state);
      }
      return lastView;
    },
    subscribe: (listener) => manager.subscribe(listener),
    login: (request) =>
      manager.login({
        baseUrl: request.serverUrl,
        credentials:
          request.auth.kind === 'password'
            ? { kind: 'password', username: request.auth.username, password: request.auth.password }
            : { kind: 'apiKey', apiKey: request.auth.apiKey },
        allowInsecureHttp: request.allowInsecureHttp,
      }),
    async logout(options) {
      await manager.logout(options);
    },
  };
}
