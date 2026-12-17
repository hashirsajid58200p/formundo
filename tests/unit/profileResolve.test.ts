import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { VaultDatabase } from '@/core/db';
import { resetFallbackStorageForTests } from '@/core/storage';
import type { LearnProfileItem } from '@/core/types';

function person(
  fullName: string,
  email: string,
  extras: Partial<LearnProfileItem>[] = []
): LearnProfileItem[] {
  return [
    {
      fieldKey: 'fullName',
      category: 'identity',
      isCustom: false,
      label: 'Full Name',
      tokens: ['full', 'name'],
      value: fullName,
    },
    {
      fieldKey: 'email',
      category: 'contact',
      isCustom: false,
      label: 'Email',
      tokens: ['email'],
      value: email,
    },
    ...extras.map((e) => ({
      fieldKey: 'city',
      category: 'location' as const,
      isCustom: false,
      label: 'City',
      tokens: ['city'],
      value: 'x',
      ...e,
    })),
  ];
}

describe('resolveProfileForLearnItems', () => {
  let db: VaultDatabase;

  beforeEach(async () => {
    await resetFallbackStorageForTests();
    db = new VaultDatabase(`formundo-profiles-${crypto.randomUUID()}`);
  });

  afterEach(async () => {
    await db.close();
  });

  it('claims the default profile for the first person, then forks a second profile', async () => {
    const first = await db.resolveProfileForLearnItems(
      person('Hashir Sajid', 'hashir-person-a@formundo.dev')
    );
    expect(first.created).toBe(false);
    expect(first.profile.name).toBe('Hashir Sajid');
    expect(first.profile.anchorEmail).toBe('hashir-person-a@formundo.dev');

    const second = await db.resolveProfileForLearnItems(
      person('Sara Ahmed', 'sara-person-b@designstudio.io')
    );
    expect(second.created).toBe(true);
    expect(second.profile.name).toBe('Sara Ahmed');
    expect(second.profile.anchorEmail).toBe('sara-person-b@designstudio.io');

    const profiles = await db.listProfiles();
    expect(profiles).toHaveLength(2);
    expect(profiles.map((p) => p.name).sort()).toEqual(['Hashir Sajid', 'Sara Ahmed']);
  });

  it('reuses a profile when the same email returns', async () => {
    await db.resolveProfileForLearnItems(person('Hashir Sajid', 'hashir@formundo.dev'));
    const again = await db.resolveProfileForLearnItems(
      person('Hashir Sajid', 'hashir@formundo.dev')
    );
    expect(again.created).toBe(false);
    expect(await db.listProfiles()).toHaveLength(1);
  });

  it('does not create profiles for non-identity field batches', async () => {
    await db.resolveProfileForLearnItems(person('Hashir Sajid', 'hashir@formundo.dev'));
    const cityOnly = await db.resolveProfileForLearnItems([
      {
        fieldKey: 'city',
        category: 'location',
        isCustom: false,
        label: 'City',
        tokens: ['city'],
        value: 'Lahore',
      },
    ]);
    expect(cityOnly.created).toBe(false);
    expect(await db.listProfiles()).toHaveLength(1);
  });
});
