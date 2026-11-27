import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import { Badge, Button, ErrorBox, Input, Modal, Pager } from './ui';

describe('accessible form fields', () => {
  it('links label, hint and error to the control and announces the error', () => {
    render(<Input label="Email" error="Invalid email" />);
    const input = screen.getByLabelText('Email');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Invalid email');
    expect(input.getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id);
  });
  it('shows no alert when valid', () => {
    render(<Input label="Name" hint="As on ID" />);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('As on ID')).toBeInTheDocument();
  });
});

describe('Button', () => {
  it('is disabled and busy while loading, so double-submits are impossible', async () => {
    const onClick = vi.fn();
    render(<Button loading onClick={onClick}>Save</Button>);
    const b = screen.getByRole('button', { name: 'Save' });
    expect(b).toBeDisabled(); expect(b).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(b);
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('ErrorBox', () => {
  it('shows server message, field details and the request reference — never a stack', () => {
    render(<ErrorBox error={new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed', 'req-123', [{ path: 'dob', message: 'Required' }])} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Request validation failed');
    expect(screen.getByText(/dob: Required/)).toBeInTheDocument();
    expect(screen.getByText(/Reference: req-123/)).toBeInTheDocument();
  });
  it('falls back to a generic message for unknown errors and offers retry', async () => {
    const retry = vi.fn();
    render(<ErrorBox error={new Error('TypeError: x is undefined at foo.ts:1')} retry={retry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong.');
    expect(screen.queryByText(/foo\.ts/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalled();
  });
});

describe('Modal', () => {
  it('is a labelled dialog, traps focus and closes on Escape', async () => {
    const onClose = vi.fn();
    render(<Modal open title="Book" onClose={onClose}><input aria-label="first" /><button>last</button></Modal>);
    expect(screen.getByRole('dialog', { name: 'Book' })).toHaveAttribute('aria-modal', 'true');
    await userEvent.tab(); await userEvent.tab(); await userEvent.tab(); await userEvent.tab();
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true); // focus never leaves the dialog
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });
  it('renders nothing when closed', () => { render(<Modal open={false} title="x" onClose={() => undefined}>hi</Modal>); expect(screen.queryByRole('dialog')).toBeNull(); });
});

describe('Pager & Badge', () => {
  it('disables Previous on the first page and Next on the last', async () => {
    const onPage = vi.fn();
    const { rerender } = render(<Pager page={1} pageSize={10} total={25} onPage={onPage} />);
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(onPage).toHaveBeenCalledWith(2);
    rerender(<Pager page={3} pageSize={10} total={25} onPage={onPage} />);
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    expect(screen.getByText(/25 results · page 3 of 3/)).toBeInTheDocument();
  });
  it('renders status text (not colour alone)', () => { render(<Badge value="checked_in" />); expect(screen.getByText('checked in')).toBeInTheDocument(); });
});
