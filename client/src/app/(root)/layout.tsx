type Props = {
  children: React.ReactNode
}

const Layout = (props: Props) => {
  const { children } = props

  return <main className='w-4xl mx-auto h-dvh'>{children}</main>
}

export default Layout
