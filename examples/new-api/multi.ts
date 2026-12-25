import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

// #region services
interface Plugin {
  name(): string;
}

class AuthPlugin implements Plugin {
  name(): string {
    return 'auth';
  }
}

class LogPlugin implements Plugin {
  name(): string {
    return 'log';
  }
}

class MetricsPlugin implements Plugin {
  name(): string {
    return 'metrics';
  }
}

const plugin = useInterface<Plugin>();
// #endregion services

// #region container
// One token, three contributions, in registration order.
export const container = defineBuilderConfig({
  name: 'PluginApp',
  injections: [
    { token: plugin, provider: AuthPlugin, multi: true },
    { token: plugin, provider: LogPlugin, multi: true },
    { token: plugin, provider: MetricsPlugin, multi: true },
  ],
});
// #endregion container

export async function run() {
  // #region resolve-all
  // `resolveAll` answers every contribution, in order. `resolve(plugin)` is `NEO_MULTI_REQUIRES_RESOLVE_ALL`.
  const plugins = container.resolveAll(plugin);
  // #endregion resolve-all
  const names = plugins.map((item) => item.name());
  await container.destroy();
  return names;
}
