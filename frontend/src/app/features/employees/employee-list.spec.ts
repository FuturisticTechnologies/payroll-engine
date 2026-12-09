import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { ApiService, Employee } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { EmployeesComponent } from './employees.component';
import {
  LOAD_PAGE_SIZE,
  VIEW_PAGE_SIZE,
  filterEmployees,
  mergeEmployees,
  sortEmployees,
} from './employee-list';

const make = (n: number, overrides: Partial<Employee> = {}): Employee =>
  ({
    id: `id-${n}`,
    first_name: `First${n}`,
    last_name: `Last${n}`,
    email: `person${n}@example.com`,
    employee_number: `EMP-${String(n).padStart(4, '0')}`,
    employment_status: 'active',
    employment_start_date: '2026-01-01',
    job_title: null,
    national_insurance_number: 'AB123456C',
    tax_code: '1257L',
    ni_category: 'A',
    ...overrides,
  }) as Employee;

describe('employee list helpers', () => {
  const people = [
    make(1, { first_name: 'Ada', last_name: 'Lovelace', job_title: 'Engineer', employment_status: 'active' }),
    make(2, { first_name: 'Grace', last_name: 'Hopper', employment_status: 'on_leave' }),
    make(3, { first_name: 'Alan', last_name: 'Turing', email: 'alan@bletchley.example' }),
  ];

  it('searches name, email, employee number and job title, ignoring case', () => {
    expect(filterEmployees(people, 'LOVELACE', '').map((e) => e.id)).toEqual(['id-1']);
    expect(filterEmployees(people, 'ada lovelace', '').length).toBe(1);
    expect(filterEmployees(people, 'bletchley', '').map((e) => e.id)).toEqual(['id-3']);
    expect(filterEmployees(people, 'emp-0002', '').map((e) => e.id)).toEqual(['id-2']);
    expect(filterEmployees(people, 'engineer', '').map((e) => e.id)).toEqual(['id-1']);
  });

  it('filters by status and combines with search', () => {
    expect(filterEmployees(people, '', 'on_leave').map((e) => e.id)).toEqual(['id-2']);
    expect(filterEmployees(people, 'turing', 'on_leave')).toEqual([]);
  });

  it('sorts by last name then first name, both directions, without mutating input', () => {
    const copy = [...people];
    expect(sortEmployees(people, 'name', 'asc').map((e) => e.last_name)).toEqual(['Hopper', 'Lovelace', 'Turing']);
    expect(sortEmployees(people, 'name', 'desc').map((e) => e.last_name)).toEqual(['Turing', 'Lovelace', 'Hopper']);
    expect(people).toEqual(copy);
  });

  it('sorts employee numbers naturally and dates chronologically', () => {
    const rows = [make(10), make(9, { employment_start_date: '2025-05-01' })];
    expect(sortEmployees(rows, 'employee_number', 'asc').map((e) => e.id)).toEqual(['id-9', 'id-10']);
    expect(sortEmployees(rows, 'employment_start_date', 'asc').map((e) => e.id)).toEqual(['id-9', 'id-10']);
  });

  it('keeps the loaded order when no sort is chosen', () => {
    expect(sortEmployees(people, null, 'asc')).toEqual(people);
  });

  it('merges pages without duplicating records that moved between pages', () => {
    const merged = mergeEmployees([make(1), make(2)], [make(2), make(3)]);
    expect(merged.map((e) => e.id)).toEqual(['id-1', 'id-2', 'id-3']);
  });
});

describe('EmployeesComponent search, paging and loading more', () => {
  let listEmployees: jasmine.Spy;

  function create(firstPage: Employee[], nextPage: Employee[] = []) {
    listEmployees = jasmine
      .createSpy('listEmployees')
      .and.callFake((_limit: number, offset: number) => of(offset === 0 ? firstPage : nextPage));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: { listEmployees, framework: () => of({ ni_categories: [] }) } },
        { provide: AuthService, useValue: { can: () => false } },
      ],
    });
    const fixture = TestBed.createComponent(EmployeesComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('requests a page with limit and offset', () => {
    create([make(1)]);
    expect(listEmployees).toHaveBeenCalledWith(LOAD_PAGE_SIZE, 0);
  });

  it('says everything is loaded when the first page is not full', () => {
    const text = (create([make(1), make(2)]).nativeElement as HTMLElement).textContent;
    expect(text).toContain('All 2 employees are loaded.');
    expect(text).not.toContain('Load more employees');
  });

  it('warns that search and sorting cover only loaded records, and loads more from the right offset', () => {
    const full = Array.from({ length: LOAD_PAGE_SIZE }, (_, i) => make(i + 1));
    const fixture = create(full, [make(LOAD_PAGE_SIZE + 1)]);
    const el = fixture.nativeElement as HTMLElement;

    expect(el.textContent).toContain(`only cover the ${LOAD_PAGE_SIZE} employees loaded so far`);

    fixture.componentInstance.loadMore();
    fixture.detectChanges();

    expect(listEmployees).toHaveBeenCalledWith(LOAD_PAGE_SIZE, LOAD_PAGE_SIZE);
    expect(fixture.componentInstance.employees().length).toBe(LOAD_PAGE_SIZE + 1);
    expect(el.textContent).toContain(`All ${LOAD_PAGE_SIZE + 1} employees are loaded.`);
  });

  it('pages the table and resets to page 1 when searching', () => {
    const rows = Array.from({ length: VIEW_PAGE_SIZE + 5 }, (_, i) => make(i + 1));
    const fixture = create(rows);
    const component = fixture.componentInstance;

    expect(component.pageItems().length).toBe(VIEW_PAGE_SIZE);
    expect(component.totalPages()).toBe(2);
    component.goToPage(2);
    expect(component.pageItems().length).toBe(5);

    component.onSearch('Last3');
    expect(component.currentPage()).toBe(1);
    expect(component.sorted().length).toBeGreaterThan(0);
    expect(component.sorted().every((e) => e.last_name.includes('Last3'))).toBeTrue();
  });

  it('toggles sort direction and exposes it to assistive technology', () => {
    const component = create([make(1), make(2)]).componentInstance;
    expect(component.ariaSort('name')).toBe('none');
    component.sortBy('name');
    expect(component.ariaSort('name')).toBe('ascending');
    component.sortBy('name');
    expect(component.ariaSort('name')).toBe('descending');
    component.sortBy('email');
    expect(component.ariaSort('name')).toBe('none');
  });

  it('offers to clear filters when nothing matches', () => {
    const fixture = create([make(1)]);
    fixture.componentInstance.onSearch('zzz-no-match');
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No employees match your search');
  });
});
