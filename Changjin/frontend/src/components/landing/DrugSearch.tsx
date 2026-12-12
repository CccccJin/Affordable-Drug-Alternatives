import { useState } from 'react';
import { DrugNameInput } from '../alternatives/DrugNameInput';
import { Link, useNavigate } from 'react-router-dom';

const lookup = (drug: string) => '/alternatives?' + new URLSearchParams({ drug });

export function DrugSearch() {
  const navigate = useNavigate();
  const [value, setValue] = useState('');
  return (
    <div className="pill-search">
      <form
        role="search"
        aria-label="FDA products"
        onSubmit={event => {
          event.preventDefault();
          const drug = value.trim();
          navigate(drug ? lookup(drug) : '/alternatives');
        }}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <circle cx="10.5" cy="10.5" r="7.5" />
          <path d="m16 16 5 5" />
        </svg>
        <DrugNameInput
          compact
          value={value}
          onEdit={setValue}
          onChoose={name => navigate(lookup(name))}
        />
        <button type="submit" aria-label="Find FDA products">
          Find <span aria-hidden="true">↗</span>
        </button>
      </form>
      <div className="pill-examples">
        <span>Try</span>
        {['Lipitor 20 mg', 'Semglee', 'Humira'].map(name => (
          <Link key={name} to={lookup(name)}>
            {name}
          </Link>
        ))}
      </div>
    </div>
  );
}
