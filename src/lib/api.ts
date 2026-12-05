import type { Channel, ChannelInput, ChannelOutput, DesktopApi } from '@core/contracts/api';

declare global {
  interface Window {
    api: DesktopApi;
  }
}

export function invoke<C extends Channel>(
  channel: C,
  ...args: ChannelInput<C> extends void ? [] : [ChannelInput<C>]
): Promise<ChannelOutput<C>> {
  return window.api.invoke(channel, ...args);
}

export const onMainEvent: DesktopApi['on'] = (event, cb) => window.api.on(event, cb);
