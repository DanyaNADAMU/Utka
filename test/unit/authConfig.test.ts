import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Authelia OIDC compatibility and root cabinet routing', () => {
  const authSrc = readFileSync(resolve(process.cwd(), 'src/auth.ts'), 'utf8');
  const proxySrc = readFileSync(resolve(process.cwd(), 'src/proxy.ts'), 'utf8');
  const rootLayoutSrc = readFileSync(resolve(process.cwd(), 'src/app/layout.tsx'), 'utf8');
  const adminLayoutSrc = readFileSync(resolve(process.cwd(), 'src/app/admin/layout.tsx'), 'utf8');
  const actionsSrc = readFileSync(resolve(process.cwd(), 'src/app/dash/actions.ts'), 'utf8');

  it('enables both pkce and state checks for Authelia v4.39', () => {
    expect(authSrc).toMatch(/checks:\s*\["pkce",\s*"state"\]/);
  });

  it('requests openid profile email groups scope explicitly', () => {
    expect(authSrc).toMatch(/scope:\s*"openid profile email groups"/);
  });

  it('keeps /admin stealth 404 ahead of the unauthenticated signin redirect', () => {
    const adminCheckIdx = proxySrc.indexOf('pathname.startsWith("/admin")');
    const unauthRedirectIdx = proxySrc.indexOf('const signinUrl = new URL(');
    expect(adminCheckIdx).toBeGreaterThan(-1);
    expect(unauthRedirectIdx).toBeGreaterThan(adminCheckIdx);
  });

  it('mounts TrafficStreamProvider only in admin layout (ZW009S)', () => {
    expect(rootLayoutSrc).not.toContain('TrafficStreamProvider');
    expect(adminLayoutSrc).toContain('TrafficStreamProvider');
  });

  it('revalidates root cabinet path instead of /dash', () => {
    expect(actionsSrc).not.toContain("revalidatePath('/dash')");
    expect(actionsSrc).toContain("revalidatePath('/')");
  });
});
