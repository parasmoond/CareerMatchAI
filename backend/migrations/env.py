from logging.config import fileConfig

from alembic import context

from backend.models import Base

if context.config.config_file_name:
    fileConfig(context.config.config_file_name)


def migrate(connection):
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()


if context.is_offline_mode():
    context.configure(
        url="postgresql+psycopg://",
        target_metadata=Base.metadata,
        literal_binds=True,
    )
    with context.begin_transaction():
        context.run_migrations()
elif "connection" in context.config.attributes:
    # Use the caller's transaction without reading the development .env.
    migrate(context.config.attributes["connection"])
else:
    from backend.database import engine

    with engine.connect() as connection:
        migrate(connection)
