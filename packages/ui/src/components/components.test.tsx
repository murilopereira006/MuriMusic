import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './button';
import { Cover } from './cover';
import { IconButton } from './icon-button';
import { Slider } from './slider';
import { Switch } from './switch';

describe('Button', () => {
  it('renders an accessible button and handles clicks', async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Tocar</Button>);
    await userEvent.click(screen.getByRole('button', { name: 'Tocar' }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('does not fire when disabled', async () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Baixar
      </Button>,
    );
    await userEvent.click(screen.getByRole('button'));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('defaults to type="button" so it never submits a surrounding form', () => {
    render(<Button>Ok</Button>);
    expect(screen.getByRole('button')).toHaveAttribute('type', 'button');
  });
});

describe('IconButton', () => {
  it('is named by its label and exposes pressed state', () => {
    render(<IconButton label="Favoritar" pressed icon={<svg aria-hidden="true" />} />);
    const button = screen.getByRole('button', { name: 'Favoritar' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
  });

  it('omits aria-pressed for plain actions', () => {
    render(<IconButton label="Próxima" icon={<svg aria-hidden="true" />} />);
    expect(screen.getByRole('button', { name: 'Próxima' })).not.toHaveAttribute('aria-pressed');
  });
});

describe('Switch', () => {
  it('toggles and reports the new value', async () => {
    const onChange = vi.fn();
    render(<Switch label="Somente Wi-Fi" checked={false} onCheckedChange={onChange} />);
    await userEvent.click(screen.getByRole('switch', { name: 'Somente Wi-Fi' }));
    expect(onChange).toHaveBeenCalledWith(true);
  });
});

describe('Slider', () => {
  it('is a labelled slider that moves with the keyboard', async () => {
    const onChange = vi.fn();
    render(<Slider label="Posição" value={10} max={100} onValueChange={onChange} />);
    const thumb = screen.getByRole('slider', { name: 'Posição' });
    expect(thumb).toHaveAttribute('aria-valuenow', '10');
    thumb.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenCalledWith(11);
  });

  it('commits on release so seeking does not spam the player', () => {
    const onCommit = vi.fn();
    render(
      <Slider
        label="Posição"
        value={10}
        max={100}
        onValueChange={() => undefined}
        onValueCommit={onCommit}
      />,
    );
    const thumb = screen.getByRole('slider', { name: 'Posição' });
    thumb.focus();
    fireEvent.keyDown(thumb, { key: 'ArrowRight' });
    fireEvent.keyUp(thumb, { key: 'ArrowRight' });
    expect(onCommit).toHaveBeenCalled();
  });
});

describe('Cover', () => {
  it('shows the image with alt text', () => {
    render(<Cover src="file://c.jpg" alt="Capa de Disco" />);
    expect(screen.getByRole('img', { name: 'Capa de Disco' })).toHaveAttribute(
      'src',
      'file://c.jpg',
    );
  });

  it('falls back to a placeholder when the image fails or is missing', () => {
    render(<Cover src="broken" alt="Capa" />);
    fireEvent.error(screen.getByRole('img', { name: 'Capa' }));
    expect(screen.queryByRole('img', { name: 'Capa' })).toBeNull();
    expect(screen.getByTestId('cover-placeholder')).toBeInTheDocument();
  });

  it('renders the placeholder directly without a source', () => {
    render(<Cover alt="Capa" />);
    expect(screen.getByTestId('cover-placeholder')).toBeInTheDocument();
  });
});
