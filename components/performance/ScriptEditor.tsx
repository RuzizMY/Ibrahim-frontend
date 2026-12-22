"use client";

// K6_TESTING — the script editor, with a small library of commented k6 examples
// to start from. One component, so the "Test an app" wizard and the saved test
// edit a script the same way. Every example reads the destination from
// __ENV.BASE_URL, which the platform sets from the test's address.
import dynamic from "next/dynamic";
import { BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IBRAHIM_MONACO_THEME, defineIbrahimTheme } from "@/lib/monaco-theme";
import { cn } from "@/lib/utils";
import { CARD_SELECTED } from "./shared";

const Editor = dynamic(() => import("@monaco-editor/react"), { ssr: false });

export interface ScriptExample {
  id: string;
  title: string;
  hint: string;
  code: string;
}

export const K6_EXAMPLES: ScriptExample[] = [
  {
    id: "simple",
    title: "Open one page",
    hint: "The smallest useful test: 10 visitors open the home page for a minute",
    code: `import http from 'k6/http'
import { check, sleep } from 'k6'

// How much traffic, and what counts as "fine".
export const options = {
  vus: 10,          // 10 simulated visitors at the same time
  duration: '1m',   // for one minute
  thresholds: {
    http_req_duration: ['p(95)<500'], // 95 of 100 requests answer within 500 ms
    http_req_failed: ['rate<0.01'],   // fewer than 1% of requests fail
  },
}

// Every visitor runs this function again and again until the test ends.
export default function () {
  // BASE_URL is the test's address, set by the platform
  const res = http.get(\`\${__ENV.BASE_URL}/\`)

  // A check is a "did I get what I expected?" — failures show up in the result.
  check(res, {
    'page loaded (status 200)': (r) => r.status === 200,
  })

  sleep(1) // a real person pauses before the next click
}
`,
  },
  {
    id: "ramp",
    title: "Visitors build up",
    hint: "Ramp from 0 to 50 visitors, hold, then ramp down — like a launch",
    code: `import http from 'k6/http'
import { check, sleep } from 'k6'

export const options = {
  // Stages change the number of visitors over time.
  stages: [
    { duration: '1m', target: 50 },  // over 1 minute, grow to 50 visitors
    { duration: '3m', target: 50 },  // stay at 50 for 3 minutes
    { duration: '30s', target: 0 },  // then everyone leaves
  ],
  thresholds: {
    http_req_duration: ['p(95)<800'],
    http_req_failed: ['rate<0.01'],
  },
}

export default function () {
  const home = http.get(\`\${__ENV.BASE_URL}/\`)
  check(home, { 'home ok': (r) => r.status === 200 })
  sleep(1)

  const products = http.get(\`\${__ENV.BASE_URL}/products\`)
  check(products, { 'products ok': (r) => r.status === 200 })
  sleep(2)
}
`,
  },
  {
    id: "spike",
    title: "Sudden spike",
    hint: "A quiet app suddenly gets 20× the visitors — a sale or a viral post",
    code: `import http from 'k6/http'
import { check, sleep } from 'k6'

export const options = {
  stages: [
    { duration: '1m', target: 10 },    // a normal, quiet minute
    { duration: '10s', target: 200 },  // a rush arrives in 10 seconds
    { duration: '1m', target: 200 },   // the rush stays
    { duration: '10s', target: 10 },   // and fades
    { duration: '1m', target: 10 },    // does the app recover?
  ],
  thresholds: {
    http_req_failed: ['rate<0.05'], // during a spike, allow up to 5% failures
  },
}

export default function () {
  const res = http.get(\`\${__ENV.BASE_URL}/\`)
  check(res, { 'still answering': (r) => r.status < 500 })
  sleep(1)
}
`,
  },
  {
    id: "login",
    title: "Sign in, then browse",
    hint: "Each visitor signs in once and reuses the token — uses secrets",
    code: `import http from 'k6/http'
import { check, sleep } from 'k6'

export const options = {
  vus: 20,
  duration: '2m',
  thresholds: {
    'http_req_duration{name:orders}': ['p(95)<1000'], // a goal for one request only
    http_req_failed: ['rate<0.01'],
  },
}

// setup() runs ONCE before the visitors start. What it returns is shared.
// Put USERNAME and PASSWORD under Advanced setup → Variables (as secrets).
export function setup() {
  const res = http.post(
    \`\${__ENV.BASE_URL}/api/login\`,
    JSON.stringify({ username: __ENV.USERNAME, password: __ENV.PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } },
  )
  check(res, { 'signed in': (r) => r.status === 200 })
  return { token: res.json('token') }
}

export default function (data) {
  const auth = { headers: { Authorization: \`Bearer \${data.token}\` } }

  // "name" groups the request in the result, however the URL changes
  const orders = http.get(\`\${__ENV.BASE_URL}/api/orders\`, { ...auth, tags: { name: 'orders' } })
  check(orders, { 'orders listed': (r) => r.status === 200 })
  sleep(1)
}
`,
  },
  {
    id: "post",
    title: "Send a form (POST)",
    hint: "Visitors create records with unique data — use on staging only",
    code: `import http from 'k6/http'
import { check, sleep } from 'k6'

export const options = {
  vus: 10,
  duration: '1m',
  thresholds: {
    http_req_duration: ['p(95)<1000'],
    checks: ['rate>0.99'], // 99% of checks must pass
  },
}

export default function () {
  // __VU is this visitor's number, __ITER how many times it has gone round —
  // together they make every submission unique.
  const body = JSON.stringify({
    email: \`load-\${__VU}-\${__ITER}@example.com\`,
    message: 'Hello from a load test',
  })

  const res = http.post(\`\${__ENV.BASE_URL}/api/contact\`, body, {
    headers: { 'Content-Type': 'application/json' },
  })

  check(res, {
    'saved (201)': (r) => r.status === 201,
    'answered fast': (r) => r.timings.duration < 1000,
  })
  sleep(1)
}
`,
  },
  {
    id: "rate",
    title: "Fixed requests per second",
    hint: "Hold 50 requests a second no matter how slow the app gets",
    code: `import http from 'k6/http'
import { check } from 'k6'

export const options = {
  scenarios: {
    steady: {
      // Arrival rate: k6 starts new requests at a fixed pace, adding visitors
      // as needed — the honest way to ask "can it take 50 a second?"
      executor: 'constant-arrival-rate',
      rate: 50,             // 50 ...
      timeUnit: '1s',       // ... per second
      duration: '2m',
      preAllocatedVUs: 20,  // visitors ready at the start
      maxVUs: 100,          // the most it may add if the app slows down
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<500'],
    dropped_iterations: ['count<10'], // could we keep the pace?
  },
}

export default function () {
  const res = http.get(\`\${__ENV.BASE_URL}/api/health\`)
  check(res, { 'ok': (r) => r.status === 200 })
}
`,
  },
];
import { confirmAction } from "@/components/ops";

export function ScriptEditor({
  value,
  onChange,
  height = 460,
  footer,
}: {
  value: string;
  onChange: (script: string) => void;
  height?: number;
  footer?: React.ReactNode;
}) {
  const current = K6_EXAMPLES.find((e) => e.code === value)?.id;
  const pick = async (example: ScriptExample) => {
    // only ask when replacing something the reader wrote
    const edited = value.trim() !== "" && !K6_EXAMPLES.some((e) => e.code === value);
    if (
      edited &&
      !(await confirmAction({
        title: `Replace your script with the "${example.title}" example?`,
        description: "What you wrote in the editor is replaced.",
        confirmLabel: "Replace script",
        tone: "danger",
      }))
    )
      return;
    onChange(example.code);
  };

  return (
    <div className="space-y-3">
      <div>
        <p className="mb-1.5 flex items-center gap-1.5 text-xs text-fg-subtle">
          <BookOpen className="size-3.5" />
          Start from an example — each one is commented line by line
        </p>
        <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
          {K6_EXAMPLES.map((example) => (
            <Button
              key={example.id}
              variant="outline"
              size="sm"
              aria-pressed={current === example.id}
              onClick={() => pick(example)}
              className={cn("h-auto flex-col items-start gap-0.5 py-2 text-left", current === example.id && CARD_SELECTED)}
            >
              <span className="text-xs font-medium text-foreground">{example.title}</span>
              <span className="whitespace-normal text-[11px] font-normal text-fg-subtle">{example.hint}</span>
            </Button>
          ))}
        </div>
      </div>
      <div className="overflow-hidden rounded-md border border-border" style={{ height }}>
        <Editor
          height="100%"
          defaultLanguage="javascript"
          theme={IBRAHIM_MONACO_THEME}
          beforeMount={defineIbrahimTheme}
          value={value}
          onChange={(next) => onChange(next ?? "")}
          options={{
            minimap: { enabled: false },
            fontSize: 13,
            fontFamily: "var(--font-mono)",
            scrollBeyondLastLine: false,
            padding: { top: 12, bottom: 12 },
            tabSize: 2,
          }}
        />
      </div>
      <div className="space-y-1 text-xs text-fg-subtle">
        <p>
          <span className="text-muted-foreground">How a k6 script reads:</span> <code className="font-mono">options</code> says how many
          visitors and for how long, and the goals (<code className="font-mono">thresholds</code>); the{" "}
          <code className="font-mono">default function</code> is what one visitor does, repeated until the test ends;{" "}
          <code className="font-mono">check()</code> records whether a response was what you expected.{" "}
          <code className="font-mono">__ENV.BASE_URL</code> is the test&apos;s address, and each variable you add is{" "}
          <code className="font-mono">__ENV.NAME</code>.{" "}
          <a href="https://grafana.com/docs/k6/latest/" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">
            k6 documentation
          </a>
        </p>
        {footer}
      </div>
    </div>
  );
}
