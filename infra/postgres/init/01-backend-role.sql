/*
Creates the backend service's own database role and schema.
It will run once, as the postgres superuser, docker runs it automatically,
thye first time when the volume is created
*/

\getenv backend_password BACKEND_DB_PASSWORD
CREATE ROLE backend LOGIN PASSWORD :'backend_password';
CREATE SCHEMA backend AUTHORIZATION backend;
