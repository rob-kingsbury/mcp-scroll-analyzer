# MCP Scroll Animation Analyzer

A Model Context Protocol (MCP) server that uses Playwright to analyze scroll-triggered animations on any webpage. Unlike GSAP generation MCPs, this focuses on **analyzing existing websites** to extract and understand animations built with GSAP, ScrollTrigger, Lenis, and CSS.

## Features

- **Open any webpage** in a real Chromium browser
- **Scroll and record** - capture video and screenshots as you scroll
- **Extract animation code** - find GSAP, ScrollTrigger, and Lenis code
- **Interactive analysis** - click, hover, and interact while recording
- **Watch specific elements** - track style changes on individual elements
- **Trace execution** - capture GSAP calls in real-time during scroll
- **Generate reports** - JSON, Markdown, or HTML reports
- **Export replicable code** - generate standalone code to recreate animations

## Installation

### 1. Install dependencies

```bash
cd mcp-scroll-analyzer
npm install
```

### 2. Install Playwright browsers

```bash
npx playwright install chromium
```

### 3. Build the TypeScript

```bash
npm run build
```

### 4. Configure Claude Code

Add the MCP server to your Claude Code configuration.

**For Claude Code CLI**, add to `~/.claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "scroll-analyzer": {
      "command": "node",
      "args": ["c:/xampp/htdocs/stompers-redesign/mcp-scroll-analyzer/dist/index.js"]
    }
  }
}
```

**For VSCode Claude Code extension**, add to your settings or workspace `.vscode/mcp.json`:

```json
{
  "mcpServers": {
    "scroll-analyzer": {
      "command": "node",
      "args": ["c:/xampp/htdocs/stompers-redesign/mcp-scroll-analyzer/dist/index.js"]
    }
  }
}
```

## Available Tools

### Page Management

| Tool | Description |
|------|-------------|
| `open_page` | Open a URL in headless browser for analysis |
| `close_browser` | Close browser and clean up resources |
| `set_output_directory` | Set where screenshots/videos/reports are saved |

### Scroll & Recording

| Tool | Description |
|------|-------------|
| `scroll_and_record` | Scroll through page, record video, capture screenshots |
| `capture_current_state` | Take screenshot at current scroll position |

### Animation Analysis

| Tool | Description |
|------|-------------|
| `extract_animation_code` | Extract GSAP, ScrollTrigger, Lenis code from scripts |
| `deep_script_analysis` | Deep analysis of all JS for animation patterns |
| `get_scroll_triggers` | Get all ScrollTrigger instances and configs |
| `analyze_lenis` | Analyze Lenis smooth scroll configuration |
| `get_animation_css` | Extract CSS animations and keyframes |

### Element Inspection

| Tool | Description |
|------|-------------|
| `watch_element` | Watch element for style changes during scroll |
| `get_element_animations` | Get all animations affecting a specific element |
| `trace_animation_execution` | Capture GSAP calls in real-time during scroll |

### Interaction

| Tool | Description |
|------|-------------|
| `interact_with_page` | Click, hover, scroll to, or type on elements |

### Output

| Tool | Description |
|------|-------------|
| `generate_report` | Generate JSON, Markdown, or HTML report |
| `export_replicable_code` | Generate standalone code (vanilla/React/Vue) |

## Usage Examples

### Basic Analysis Workflow

```
1. open_page(url: "https://example.com")
2. scroll_and_record()
3. extract_animation_code()
4. get_scroll_triggers()
5. generate_report(format: "markdown")
6. close_browser()
```

### Watch a Specific Element

```
1. open_page(url: "https://example.com")
2. watch_element(selector: ".hero-title", scrollThrough: true)
3. get_element_animations(selector: ".hero-title")
```

### Extract and Replicate

```
1. open_page(url: "https://example.com")
2. scroll_and_record()
3. deep_script_analysis()
4. export_replicable_code(framework: "react")
```

### Interactive Testing

```
1. open_page(url: "https://example.com")
2. interact_with_page(action: "click", selector: ".menu-button")
3. capture_current_state()
4. interact_with_page(action: "scroll_to", selector: "#contact")
```

## Output Directory

By default, outputs are saved to `./scroll-analysis-output/`. Change with:

```
set_output_directory(path: "C:/my/custom/path")
```

Outputs include:
- Screenshots (`frame-0001.png`, `capture-*.png`)
- Videos (automatically captured by Playwright)
- Reports (`analysis-*.md`, `analysis-*.json`, `analysis-*.html`)
- Replicated code (`replicated-animation.html`, `.jsx`, `.vue`)

## How It Differs from GSAP Generation MCPs

| Feature | Generation MCPs | This Analyzer MCP |
|---------|-----------------|-------------------|
| Purpose | Create new animations | Analyze existing sites |
| Input | Natural language intent | URLs/existing pages |
| Output | GSAP code to use | Analysis reports, extracted code |
| Browser | Not needed | Playwright for real rendering |
| Use case | Building new features | Learning, debugging, reverse engineering |

## Technical Details

- Built with TypeScript and MCP SDK
- Uses Playwright for real browser automation
- Supports headless Chromium
- Records video automatically
- Injects tracers to capture runtime GSAP calls
- Extracts both inline and external scripts

## Troubleshooting

### "Browser not found"
Run `npx playwright install chromium`

### "No page open"
Call `open_page` before other analysis tools

### Cross-origin scripts not analyzed
External scripts from different domains may be blocked. The tool automatically handles this gracefully.

### Video not recording
Ensure output directory exists and is writable.

## License

MIT
