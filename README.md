# QA Framework Generator

An AI-powered web application that generates complete test automation frameworks and executes them in real-time. Point it at any website, select your language and framework, and watch as Claude AI creates a professional test suite that you can run instantly.

![AI-Powered](https://img.shields.io/badge/AI-Powered-purple) ![Docker](https://img.shields.io/badge/Docker-Ready-blue) ![License](https://img.shields.io/badge/License-MIT-green)

## Screenshots

![Agent pipeline showing a drafted test plan awaiting approval](./screenshots/agent-pipeline.png)

*Describe what to test, and the agents draft a plan for you to edit and approve before any code is written.*

![File explorer showing a generated page object](./screenshots/code-viewer.png)

*Browse the generated framework, here a Python and Playwright page object for a public demo login page.*

![Test report with five passing tests](./screenshots/test-report.png)

*Run the generated tests and read the results in the app.*

## Features

- **AI-Powered Generation**: Uses Claude AI to analyze websites and generate comprehensive test frameworks
- **Multiple Languages**: Support for Python, Java, and JavaScript
- **Multiple Frameworks**: Playwright, Selenium, Cypress, TestNG, JUnit, and more
- **Live Test Execution**: Run generated tests directly in the browser with real-time output streaming
- **Visual Test Reports**: Allure-style test reports with pass/fail metrics, duration, and expandable error details
- **Browser Selection**: Choose between Chromium, Firefox, or WebKit (Safari)
- **Headed/Headless Mode**: Watch tests run in a browser or run silently in the background
- **IDE-Style Code Viewer**: Browse generated files with folder tree, line numbers, and syntax awareness
- **Download as ZIP**: Export your generated framework to use in your own projects
- **Docker Ready**: Fully containerized for consistent environments

## Quick Start

### Prerequisites

- [Docker](https://www.docker.com/products/docker-desktop/) installed and running
- [Anthropic API Key](https://console.anthropic.com/)

### Installation

1. **Clone the repository**
   ```bash
   git clone https://github.com/JimGray9999/qa-framework-generator.git
   cd qa-framework-generator
   ```

2. **Create environment file**
   ```bash
   cp .env.example .env
   ```

3. **Add your Anthropic API key**
   ```bash
   # Edit .env and add your key
   ANTHROPIC_API_KEY=sk-ant-your-key-here
   ```

4. **Build and run with Docker**
   ```bash
   docker compose up --build
   ```

5. **Open the app**
   
   Navigate to [http://localhost:3001](http://localhost:3001) — this origin is now whitelisted by default so the backend accepts requests from the Docker-served frontend.

## Usage

1. **Configure your framework**
   - Select a programming language (Python, Java, JavaScript)
   - Choose a testing framework (Playwright, Selenium, etc.)
   - Enter the target website URL
   - Pick your browser (Chromium, Firefox, WebKit)
   - Toggle headed mode if you want to watch tests run

2. **Generate the framework**
   - Click "Generate Framework"
   - Watch as Claude AI creates page objects, test cases, and configuration files

3. **Review the code**
   - Browse generated files in the IDE-style viewer
   - Files are organized by folder (pages/, tests/)
   - Line numbers included for easy reference

4. **Run the tests**
   - Click "Run Tests" and watch real-time output
   - See live progress as each test executes

5. **View results & export**
   - See pass/fail metrics in the visual report
   - Expand individual tests to see error details
   - Download the framework as a ZIP for your own projects

## Host it as a public website

Hosted mode lets visitors generate and download frameworks with their own AI key. It never uses your keys and never runs generated code.

```bash
docker build -f Dockerfile.hosted -t qa-framework-site .
```

```bash
docker run --cap-add=SYS_ADMIN -p 3001:3001 -e QAFG_PUBLIC_ORIGIN=http://localhost:3001 -e QAFG_TRUST_PROXY=0 qa-framework-site
```

On a hosting platform, set these and run a single instance:

| Variable | Value |
|---|---|
| `QAFG_PUBLIC_ORIGIN` | The site's address, e.g. `https://qa.example.com` |
| `QAFG_TRUST_PROXY` | Number of reverse proxies in front of the app. It differs per platform (`3` on Render) |

Sites that build their page with JavaScript, such as Sauce Demo, are read with a headless Chromium. It runs only with Chromium's sandbox, which Docker allows with `--cap-add=SYS_ADMIN`. If your platform does not allow that, those sites get generic selectors. See "Hosted mode" in [CLAUDE.md](CLAUDE.md) for the alternatives.

### Free on Render

`render.yaml` sets everything up. In Render, choose **New > Blueprint** and pick this repository. When asked for `QAFG_PUBLIC_ORIGIN`, enter `https://qa-framework-generator.onrender.com`. If Render gives the site a different address, change the variable to match, or the site will not work in the browser.

- The site sleeps after 15 minutes without visitors and takes about a minute to wake.
- Free services in one Render workspace share 750 hours a month.
- Page rendering is off to stay within 512 MB of memory, so JavaScript-built sites get generic selectors. To try it, set `QAFG_RENDER_PAGES` to `auto` and watch the log.

These limits are as published in December 2026.

## Claude Code Plugin

[`plugin/`](plugin/README.md) offers the same idea as a Claude Code plugin. It generates a framework from a live site, and also converts existing suites, such as Selenium to Playwright. It runs without this app.

```bash
claude --plugin-dir ./plugin
```

## Project Structure

```
qa-framework-generator/
├── src/
│   ├── App.jsx           # React frontend component
│   └── main.jsx          # React entry point
├── server.js             # Express backend server
├── index.html            # HTML template
├── vite.config.js        # Vite build configuration
├── Dockerfile            # Docker container configuration
├── docker-compose.yml    # Docker Compose orchestration
├── package.json          # Node.js dependencies
├── .env.example          # Environment variables template
└── README.md
```

## Tech Stack

| Category | Technologies |
|----------|--------------|
| **Frontend** | React 18, Vite, Custom CSS |
| **Backend** | Node.js, Express, Server-Sent Events |
| **AI** | Anthropic Claude API |
| **Testing** | Playwright, pytest, pytest-json-report |
| **DevOps** | Docker, Docker Compose, Xvfb |

## API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/generate` | POST | Generate test framework using Claude AI |
| `/api/run-tests` | POST | Execute tests and stream results via SSE |
| `/api/download-zip` | POST | Download generated files as ZIP |
| `/api/health` | GET | Health check endpoint |

## Development

### Running Locally (without Docker)

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Start the development servers**
   ```bash
   npm run dev:all
   ```
   This runs both the Vite dev server (frontend) and Express server (backend) concurrently.

### Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `ANTHROPIC_API_KEY` | Your Anthropic API key | Yes |
| `PORT` | Server port (default: 3001) | No |
| `NODE_ENV` | Environment (production/development) | No |
| `QAFG_ALLOWED_ORIGIN` | Optional extra origin to allow through CORS (default includes http://localhost:5173 and http://localhost:3001) | No |
| `QAFG_RENDER_PAGES` | `auto` (default) or `off`. When Playwright is installed (`npm install --no-save playwright && npx playwright install chromium`), pages that serve an empty JavaScript shell are rendered in headless Chromium to find real selectors. This means the server browses the URLs users submit; set `off` to disable. | No |

## Roadmap

- [ ] Syntax highlighting in code viewer
- [ ] Support for more testing frameworks
- [ ] Site crawler for automatic element detection
- [ ] GitHub integration (push generated frameworks directly)
- [ ] Test history and comparison
- [ ] Custom prompt templates
- [ ] CI/CD pipeline templates

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/AmazingFeature`)
3. Commit your changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Acknowledgments

- [Anthropic](https://anthropic.com) for the Claude API
- [Playwright](https://playwright.dev) for browser automation
- [Sauce Demo](https://saucedemo.com) for providing a great test target site

## Author

**Jim Gray** - QA Engineer with 8 years of automation testing experience

- LinkedIn: [Connect with me](https://linkedin.com/in/jgray00)

---

Built with [Claude AI](https://claude.ai) and a lot of ☕
