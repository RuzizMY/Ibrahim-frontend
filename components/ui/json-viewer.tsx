"use client";

import React, { useState } from 'react';
import { ChevronRight, ChevronDown, Copy, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface JsonViewerProps {
  data: any;
  initiallyExpanded?: boolean;
}

const JsonNode = ({ keyName, value, isLast, initiallyExpanded = false }: { keyName?: string, value: any, isLast: boolean, initiallyExpanded?: boolean }) => {
  const [expanded, setExpanded] = useState(initiallyExpanded);
  
  const isObject = value !== null && typeof value === 'object' && !Array.isArray(value);
  const isArray = Array.isArray(value);
  const isComplex = isObject || isArray;

  const toggleExpand = (e: React.MouseEvent) => {
    e.stopPropagation();
    setExpanded(!expanded);
  };

  const renderValue = () => {
    if (value === null) return <span className="text-muted-foreground">null</span>;
    if (typeof value === 'boolean') return <span className="text-amber-500">{value ? 'true' : 'false'}</span>;
    if (typeof value === 'number') return <span className="text-blue-400">{value}</span>;
    if (typeof value === 'string') return <span className="text-emerald-500">&quot;{value}&quot;</span>;
    return null;
  };

  if (!isComplex) {
    return (
      <div className="pl-4 font-mono text-sm leading-6">
        {keyName && <span className="text-sky-400">&quot;{keyName}&quot;</span>}
        {keyName && <span className="text-foreground mr-1">:</span>}
        {renderValue()}
        {!isLast && <span className="text-foreground">,</span>}
      </div>
    );
  }

  const keys = Object.keys(value);
  const isEmpty = keys.length === 0;

  return (
    <div className="pl-4 font-mono text-sm leading-6">
      <div className="flex items-center cursor-pointer select-none group" onClick={toggleExpand}>
        <span className="w-4 h-4 inline-flex items-center justify-center mr-1 text-muted-foreground group-hover:text-foreground">
          {!isEmpty && (expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />)}
        </span>
        {keyName && <span className="text-sky-400">&quot;{keyName}&quot;</span>}
        {keyName && <span className="text-foreground mr-1">:</span>}
        <span className="text-muted-foreground">{isArray ? '[' : '{'}</span>
        {!expanded && !isEmpty && <span className="text-muted-foreground mx-1">...</span>}
        {!expanded && <span className="text-muted-foreground">{isArray ? ']' : '}'}{!isLast && ','}</span>}
      </div>
      
      {expanded && !isEmpty && (
        <div>
          {keys.map((k, i) => (
            <JsonNode 
              key={k} 
              keyName={isArray ? undefined : k} 
              value={value[k as keyof typeof value]} 
              isLast={i === keys.length - 1}
              initiallyExpanded={initiallyExpanded}
            />
          ))}
          <div className="pl-5 text-muted-foreground">
            {isArray ? ']' : '}'}{!isLast && ','}
          </div>
        </div>
      )}
    </div>
  );
};

export function JsonViewer({ data, initiallyExpanded = true }: JsonViewerProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(JSON.stringify(data, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="relative rounded-md bg-zinc-950 p-4 border border-border overflow-x-auto">
      <Button 
        variant="ghost" 
        size="icon" 
        className="absolute top-2 right-2 h-6 w-6 text-muted-foreground hover:text-foreground"
        onClick={handleCopy}
      >
        {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
      </Button>
      <div className="text-foreground">
        <JsonNode value={data} isLast={true} initiallyExpanded={initiallyExpanded} />
      </div>
    </div>
  );
}
