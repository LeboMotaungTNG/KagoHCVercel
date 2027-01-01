const localDemoStyle =
  'https://tiles.openfreemap.org/styles/liberty';

export function resolveTimeMapStyle(
  configured: unknown,
  development: boolean,
  hostname: string
): string {

  const localDevelopment =
    development &&
    [
      'localhost',
      '127.0.0.1'
    ].includes(hostname);

  if (
    configured === undefined ||
    configured === null ||
    (
      typeof configured === 'string' &&
      configured.trim() === ''
    )
  ) {

    return localDevelopment
      ? localDemoStyle
      : '';
  }

  if (typeof configured !== 'string') {
    return '';
  }

  try {

    const url = new URL(
      configured.trim()
    );

    if (
      url.username ||
      url.password ||
      url.hash
    ) {
      return '';
    }

    const localProvider = [
      'localhost',
      '127.0.0.1',
      '[::1]'
    ].includes(url.hostname);

    if (!localDevelopment && localProvider) {
      return '';
    }

    if (url.protocol === 'https:') {
      return url.toString();
    }

    if (
      localDevelopment &&
      localProvider &&
      url.protocol === 'http:'
    ) {
      return url.toString();
    }

    return '';

  } catch {
    return '';
  }
}
