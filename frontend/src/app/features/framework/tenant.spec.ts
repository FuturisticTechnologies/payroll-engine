import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { ApiService, Tenant } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { FrameworkComponent } from './framework.component';
import { TenantFormComponent, slugify } from './tenant-form.component';

const frequencies = [{ code: 'monthly', label: 'Monthly' }];
const framework = {
  pay_frequencies: [
    { code: 'monthly', label: 'Monthly', periods_per_tax_year: 12, hmrc_payment_frequency: 'monthly' },
  ],
  roles: [],
  contract_types: [],
  ni_categories: [],
};
const tenant = { id: 't1', name: 'Acme', slug: 'acme' } as Tenant;

describe('slugify', () => {
  it('makes a valid slug from a name', () => {
    expect(slugify('Acme Ltd.')).toBe('acme-ltd');
    expect(slugify('  --Hello,  World!-- ')).toBe('hello-world');
  });
});

describe('TenantFormComponent', () => {
  let createTenant: jasmine.Spy;

  function create() {
    TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: { createTenant } }] });
    const fixture = TestBed.createComponent(TenantFormComponent);
    fixture.componentRef.setInput('payFrequencies', frequencies);
    fixture.detectChanges();
    return fixture;
  }

  function fill(fixture: ReturnType<typeof create>, slug = 'acme') {
    fixture.componentInstance.form.patchValue({ name: 'Acme', legal_name: 'Acme Ltd', slug });
  }

  beforeEach(() => {
    createTenant = jasmine.createSpy('createTenant').and.returnValue(of(tenant));
  });

  it('does not submit an invalid form and shows inline errors', () => {
    const fixture = create();
    fixture.componentInstance.submit();
    fixture.detectChanges();

    expect(createTenant).not.toHaveBeenCalled();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Trading name is required.');
  });

  it('rejects slugs with invalid characters', () => {
    const fixture = create();
    fill(fixture, 'Not Valid!');
    expect(fixture.componentInstance.form.controls.slug.errors?.['pattern']).toBeTruthy();
  });

  it('suggests a slug from the name until the slug is edited', () => {
    const fixture = create();
    fixture.componentInstance.form.controls.name.setValue('Brand New Co');
    expect(fixture.componentInstance.form.controls.slug.value).toBe('brand-new-co');
  });

  it('sends optional fields as null and emits the created tenant', () => {
    const fixture = create();
    let emitted: Tenant | undefined;
    fixture.componentInstance.created.subscribe((t) => (emitted = t));
    fill(fixture);
    fixture.componentInstance.submit();

    const [payload, key] = createTenant.calls.mostRecent().args;
    expect(payload.paye_reference).toBeNull();
    expect(payload.slug).toBe('acme');
    expect(key).toContain('ui-tenant-');
    expect(emitted).toEqual(tenant);
  });

  it('shows a duplicate slug as an error on the slug field', () => {
    createTenant.and.returnValue(throwError(() => new HttpErrorResponse({ status: 409 })));
    const fixture = create();
    fill(fixture);
    fixture.componentInstance.submit();
    fixture.detectChanges();

    const slug = fixture.componentInstance.form.controls.slug;
    expect(slug.errors?.['server']).toContain('already exists');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('already exists');
    expect(fixture.componentInstance.error()).toBeNull();

    slug.setValue('acme-2');
    expect(slug.errors).toBeNull();
  });

  it('reuses the idempotency key when retrying an unchanged request', () => {
    createTenant.and.returnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    const fixture = create();
    fill(fixture);
    fixture.componentInstance.submit();
    fixture.componentInstance.submit();

    const keys = createTenant.calls.allArgs().map((args) => args[1]);
    expect(keys[0]).toBe(keys[1]);
    expect(fixture.componentInstance.error()).toContain('server');
  });
});

describe('FrameworkComponent permissions', () => {
  function create(permissions: string[], api: Record<string, unknown>) {
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiService, useValue: api },
        { provide: AuthService, useValue: { can: (p: string) => permissions.includes(p) } },
      ],
    });
    const fixture = TestBed.createComponent(FrameworkComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the catalogue without requesting tenants when tenants:manage is missing', () => {
    const listTenants = jasmine.createSpy('listTenants');
    const el = create(['employees:read'], { framework: () => of(framework), listTenants });

    expect(listTenants).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Pay frequencies');
    expect(el.textContent).not.toContain('Add employer tenant');
  });

  it('shows the create form and tenants for authorised users', () => {
    const el = create(['employees:read', 'tenants:manage'], {
      framework: () => of(framework),
      listTenants: () => of([tenant]),
    });
    expect(el.textContent).toContain('Add employer tenant');
    expect(el.textContent).toContain('Acme');
  });

  it('keeps the catalogue visible when the tenant request fails', () => {
    const el = create(['employees:read', 'tenants:manage'], {
      framework: () => of(framework),
      listTenants: () => throwError(() => new HttpErrorResponse({ status: 500 })),
    });
    expect(el.textContent).toContain('Could not load tenants');
    expect(el.textContent).toContain('Pay frequencies');
  });
});
