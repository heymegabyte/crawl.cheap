## ADDED Requirements

### Requirement: Hosted MCP document uploads

The hosted MCP SHALL accept a local file name to obtain upload instructions and SHALL accept the resulting upload reference for parse completion. It SHALL retain direct remote URL and inline modes. The upload instructions SHALL describe the existing HTTP PUT transport and SHALL NOT contain the caller's credentials.

#### Scenario: Create and complete an upload

- **WHEN** an authenticated caller initiates a PDF upload and sends the bytes to the supplied capability URL
- **THEN** parsing its reference under the same owner returns the document contents

#### Scenario: Wrong upload owner

- **WHEN** an authenticated caller supplies an upload reference from another owner
- **THEN** no document bytes are returned
