# Contributing to Hyphae Middleware

Thank you for your interest in contributing to Hyphae Middleware! This document provides guidelines and information about contributing to this project.

## 📋 Table of Contents

- [Code of Conduct](#code-of-conduct)
- [Getting Started](#getting-started)
- [Development Setup](#development-setup)
- [How to Contribute](#how-to-contribute)
- [Pull Request Process](#pull-request-process)
- [Coding Standards](#coding-standards)
- [Testing](#testing)
- [Documentation](#documentation)

## Code of Conduct

By participating in this project, you agree to abide by our [Code of Conduct](CODE_OF_CONDUCT.md). Please read it before contributing.

## Getting Started

1. **Fork the repository** on GitHub
2. **Clone your fork** locally:
   ```bash
   git clone https://github.com/YOUR_USERNAME/hyphae-middleware.git
   cd hyphae-middleware
   ```
3. **Add the upstream remote**:
   ```bash
   git remote add upstream https://github.com/neodomus/hyphae-middleware.git
   ```

## Development Setup

1. Install dependencies:
   ```bash
   cd backend
   npm install
   ```

2. Copy the example configuration:
   ```bash
   cp .env.example .env
   cp config.example.json config.json
   ```

3. Initialize the database:
   ```bash
   npm run db:reset
   ```

4. Run tests to verify setup:
   ```bash
   npm test
   ```

5. Start the development server:
   ```bash
   npm start
   ```

## How to Contribute

### Reporting Bugs

- Check if the bug has already been reported in [Issues](https://github.com/neodomus/hyphae-middleware/issues)
- If not, create a new issue using the **Bug Report** template
- Include as much detail as possible: steps to reproduce, expected behavior, actual behavior, environment details

### Suggesting Features

- Check existing [Issues](https://github.com/neodomus/hyphae-middleware/issues) for similar suggestions
- Create a new issue using the **Feature Request** template
- Explain the use case and why this feature would be valuable

### Submitting Code

1. **Create a branch** for your changes:
   ```bash
   git checkout -b feature/your-feature-name
   # or
   git checkout -b fix/your-bug-fix
   ```

2. **Make your changes** following our [Coding Standards](#coding-standards)

3. **Write/update tests** for your changes

4. **Run the test suite**:
   ```bash
   npm test
   npm run lint
   ```

5. **Commit your changes** with a descriptive message:
   ```bash
   git commit -m "feat: add support for custom validators"
   # or
   git commit -m "fix: resolve rate limiter edge case"
   ```

6. **Push to your fork**:
   ```bash
   git push origin feature/your-feature-name
   ```

7. **Open a Pull Request** against the `main` branch

## Pull Request Process

1. Ensure all tests pass and there are no lint errors
2. Update documentation if you're changing functionality
3. Add your changes to the `CHANGELOG.md` under "Unreleased"
4. Request review from maintainers
5. Address any feedback from reviewers
6. Once approved, a maintainer will merge your PR

### PR Title Convention

Use [Conventional Commits](https://www.conventionalcommits.org/) format:

- `feat:` - New feature
- `fix:` - Bug fix
- `docs:` - Documentation only
- `style:` - Code style (formatting, semicolons, etc.)
- `refactor:` - Code refactoring
- `test:` - Adding or updating tests
- `chore:` - Maintenance tasks

## Coding Standards

### JavaScript Style

- Use ES6+ features where appropriate
- Follow the existing ESLint configuration
- Use meaningful variable and function names
- Add JSDoc comments for public functions

### File Organization

```
backend/
├── src/
│   ├── middleware/     # Express middleware
│   ├── db/             # Database utilities
│   ├── discovery/      # Auto-discovery features
│   ├── utils/          # Helper functions
│   └── schemas/        # JSON schemas
├── scripts/            # CLI and build scripts
├── tests/              # Test files
└── db/
    ├── migrations/     # Knex migrations
    └── seeds/          # Knex seeds
```

### Commit Messages

- Use present tense ("add feature" not "added feature")
- Use imperative mood ("move cursor to..." not "moves cursor to...")
- Limit first line to 72 characters
- Reference issues when applicable (`fixes #123`)

## Testing

### Running Tests

```bash
# Run all tests
npm test

# Run specific test file
npm test -- tests/api.test.js

# Run with coverage
npm test -- --coverage
```

### Writing Tests

- Place tests in the `tests/` directory
- Name test files with `.test.js` suffix
- Use descriptive test names
- Test both success and error cases
- Mock external dependencies when appropriate

### Test Structure

```javascript
describe('Feature/Module', () => {
  beforeEach(() => {
    // Setup
  });

  test('should do something specific', async () => {
    // Arrange
    // Act
    // Assert
  });
});
```

## Documentation

- Update `README.md` for user-facing changes
- Update `_doc/TECHNICAL.md` for architectural changes
- Update `_doc/USERGUIDE.md` for configuration changes
- Keep Portuguese documentation in sync (`_doc/pt_br/`)
- Add JSDoc comments for new public APIs

## Questions?

If you have questions, feel free to:

- Open a [Discussion](https://github.com/neodomus/hyphae-middleware/discussions)
- Create an issue with the "question" label

Thank you for contributing! 🎉
